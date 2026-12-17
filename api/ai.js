/* global Services, Cc, Ci */
"use strict";

// AI assistant of the compose window. Off by default. It sends ONLY the text
// shown in the "will be sent" box: the selection (or, for "Write", the notes
// typed there). No other part of the message, no subject, no quoted thread and
// no addresses. API keys live in Thunderbird's password manager.
// Loaded by implementation.js (loadSubScript).

const AI_PROVIDERS = {
  openai: { name: "OpenAI", type: "openai", base: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  anthropic: { name: "Anthropic (Claude)", type: "anthropic", base: "https://api.anthropic.com/v1", model: "claude-haiku-5-5" },
  gemini: { name: "Google (Gemini)", type: "gemini", base: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-2.0-flash" },
  grok: { name: "xAI (Grok)", type: "openai", base: "https://api.x.ai/v1", model: "grok-3" },
  groq: { name: "Groq", type: "openai", base: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
  openrouter: { name: "OpenRouter", type: "openai", base: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" },
  ollama: { name: "Ollama (local)", type: "openai", base: "http://localhost:11434/v1", model: "llama3.2", noKey: true },
};
const AI_LANGUAGES = { pl: "Polish", en: "English", de: "German", fr: "French", es: "Spanish", uk: "Ukrainian" };
const AI_STYLE_KEYS = ["Formal", "Short", "Casual", "Fix"];
const LOGIN_ORIGIN = "chrome://ribbonbird";

this.aiTools = {
  providers: AI_PROVIDERS,

  async logins(provider) {
    const realm = "ai:" + provider;
    return Services.logins.searchLoginsAsync
      ? Services.logins.searchLoginsAsync({ origin: LOGIN_ORIGIN, httpRealm: realm })
      : Services.logins.findLogins(LOGIN_ORIGIN, null, realm);
  },

  async getKey(provider) {
    return (await this.logins(provider))[0]?.password || "";
  },

  // An empty key removes the stored one.
  async setKey(provider, key) {
    if (!AI_PROVIDERS[provider]) {
      return false;
    }
    for (const login of await this.logins(provider)) {
      // Newer Thunderbird has only the async name, older only the sync one.
      if (Services.logins.removeLoginAsync) {
        await Services.logins.removeLoginAsync(login);
      } else {
        Services.logins.removeLogin(login);
      }
    }
    if (key) {
      const login = Cc["@mozilla.org/login-manager/loginInfo;1"].createInstance(Ci.nsILoginInfo);
      login.init(LOGIN_ORIGIN, null, "ai:" + provider, "api-key", key, "", "");
      if (Services.logins.addLoginAsync) {
        await Services.logins.addLoginAsync(login);
      } else {
        Services.logins.addLogin(login);
      }
    }
    return true;
  },

  // Request of one provider. Sampling parameters are left out on purpose: newer
  // models of several providers reject them.
  build({ provider, model, key, system, text, ollamaUrl }) {
    const info = AI_PROVIDERS[provider];
    const base = provider === "ollama" && ollamaUrl ? ollamaUrl.replace(/\/+$/, "") : info.base;
    const headers = { "Content-Type": "application/json" };
    const name = model || info.model;
    if (info.type === "anthropic") {
      headers["x-api-key"] = key;
      headers["anthropic-version"] = "2023-06-01";
      return { url: `${base}/messages`, headers, body: { model: name, max_tokens: 8192, system, messages: [{ role: "user", content: text }] } };
    }
    if (info.type === "gemini") {
      headers["x-goog-api-key"] = key;
      return {
        url: `${base}/models/${encodeURIComponent(name)}:generateContent`,
        headers,
        body: { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text }] }] },
      };
    }
    if (key) {
      headers.Authorization = `Bearer ${key}`;
    }
    return { url: `${base}/chat/completions`, headers, body: { model: name, messages: [{ role: "system", content: system }, { role: "user", content: text }] } };
  },

  parse(provider, data) {
    const type = AI_PROVIDERS[provider].type;
    const answer =
      type === "anthropic"
        ? (data.content || []).filter(part => part.type === "text").map(part => part.text).join("")
        : type === "gemini"
          ? (data.candidates?.[0]?.content?.parts || []).map(part => part.text || "").join("")
          : data.choices?.[0]?.message?.content || "";
    return answer.trim();
  },

  async complete(request) {
    const { win, provider } = request;
    const info = AI_PROVIDERS[provider];
    if (!info) {
      throw new Error("Unknown provider: " + provider);
    }
    const key = info.noKey ? "" : await this.getKey(provider);
    if (!info.noKey && !key) {
      throw new Error(request.noKeyText);
    }
    const { url, headers, body } = this.build({ ...request, key });
    const controller = new win.AbortController();
    const timer = win.setTimeout(() => controller.abort(), 90000);
    try {
      const response = await win.fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: controller.signal, credentials: "omit" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(`${response.status}: ${data.error?.message || response.statusText}`);
      }
      const answer = this.parse(provider, data);
      if (!answer) {
        throw new Error(request.emptyText);
      }
      return answer;
    } finally {
      win.clearTimeout(timer);
    }
  },

  styles(settings, t) {
    return settings.aiStyles?.length
      ? settings.aiStyles
      : AI_STYLE_KEYS.map(key => ({ name: t("aiStyle" + key), prompt: t("aiPrompt" + key) }));
  },

  // Menu under a ribbon button (styles, languages).
  menu(win, anchor, entries) {
    const doc = win.document;
    doc.getElementById("om-ai-menu")?.remove();
    const popup = doc.createXULElement("menupopup");
    popup.id = "om-ai-menu";
    for (const [label, action] of entries) {
      const item = doc.createXULElement("menuitem");
      item.setAttribute("label", label);
      item.addEventListener("command", action);
      popup.append(item);
    }
    (doc.getElementById("mainPopupSet") || doc.documentElement).append(popup);
    popup.openPopup(anchor, { position: "after_start" });
  },

  show(win, anchor, kind, t, settings, openSettings) {
    const open = task => this.panel(win, anchor, task, t, settings, openSettings);
    if (kind === "rewrite") {
      this.menu(win, anchor, this.styles(settings, t).map(style => [style.name, () => open({ kind, style })]));
    } else if (kind === "translate") {
      this.menu(win, anchor, Object.keys(AI_LANGUAGES).map(lang => [t("aiLang_" + lang), () => open({ kind, lang })]));
    } else {
      open({ kind });
    }
  },

  system(task) {
    const only = " Work only with the text you are given. Return only the result, without comments, preamble or quotation marks.";
    if (task.kind === "rewrite") {
      return `You edit emails. Rewrite the text as instructed, in its original language. Instruction: ${task.style.prompt}${only}`;
    }
    if (task.kind === "translate") {
      return `You are a translator. Translate the text into ${AI_LANGUAGES[task.lang]}, keeping its tone and line breaks.${only}`;
    }
    if (task.kind === "write") {
      return `You write emails. Turn the notes into a complete email body, in the language of the notes unless they ask for another. Do not add a subject line. Do not invent facts, names or dates.${only}`;
    }
    return `Suggest three short email subject lines for the text, in its language, one per line, without numbering.${only}`;
  },

  panel(win, anchor, task, t, settings, openSettings) {
    const doc = win.document;
    doc.getElementById("om-ai")?.remove();
    const html = (tag, className, text) => {
      const el = doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
      el.className = className || "";
      if (text) {
        el.textContent = text;
      }
      return el;
    };
    // The selection as it is now; the answer goes back into the same place.
    const editor = win.GetCurrentEditor?.();
    const selection = editor?.selection;
    const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
    const selected = selection ? selection.toString() : "";
    const marked = range ? range.toString() : "";

    const panel = doc.createXULElement("panel");
    panel.id = "om-ai";
    panel.setAttribute("type", "arrow");
    panel.setAttribute("noautohide", "true");
    const box = html("div", "om-ai-box");
    const title = {
      rewrite: () => `${t("btnAiRewrite")}: ${task.style.name}`,
      translate: () => `${t("btnAiTranslate")}: ${t("aiLang_" + task.lang)}`,
      write: () => t("btnAiWrite"),
      subject: () => t("btnAiSubject"),
    }[task.kind]();
    const provider = AI_PROVIDERS[settings.aiProvider] || AI_PROVIDERS.openai;
    const source = html("textarea", "om-ai-source");
    source.rows = 6;
    source.value = selected;
    // Only "Write" lets the user type here; the other tasks send the selection.
    source.readOnly = task.kind !== "write";
    source.placeholder = t(task.kind === "write" ? "aiNotes" : "aiSelectFirst");
    const status = html("p", "om-ai-status");
    const result = html("textarea", "om-ai-result");
    result.rows = 8;
    result.hidden = true;
    const subjects = html("div", "om-ai-subjects");
    const buttons = html("div", "om-ai-buttons");
    const button = (label, className) => {
      const el = html("button", className, label);
      el.type = "button";
      buttons.append(el);
      return el;
    };
    const go = button(t("aiSend"), "om-ai-primary om-ai-go");
    const apply = button(t(selected ? "aiReplace" : "aiInsert"), "om-ai-primary om-ai-apply");
    const copy = button(t("aiCopy"), "om-ai-copy");
    const options = button(t("aiSettings"), "om-ai-options");
    const close = button(t("aiClose"), "om-ai-close");
    apply.hidden = copy.hidden = true;
    go.disabled = !source.value.trim();
    source.addEventListener("input", () => (go.disabled = !source.value.trim()));

    box.append(
      html("p", "om-ai-title", title),
      html("p", "om-ai-note", `${t("aiWillSend")} ${provider.name}`),
      source,
      status,
      result,
      subjects,
      buttons
    );
    panel.append(box);
    (doc.getElementById("mainPopupSet") || doc.documentElement).append(panel);

    const setSubject = value => {
      const field = doc.getElementById("msgSubject");
      field.value = value;
      field.dispatchEvent(new win.Event("input", { bubbles: true }));
      win.gContentChanged = true;
      panel.hidePopup();
    };

    go.addEventListener("click", async () => {
      go.disabled = true;
      apply.hidden = copy.hidden = result.hidden = true;
      subjects.replaceChildren();
      status.textContent = t("aiWorking");
      try {
        const answer = await this.complete({
          win,
          provider: settings.aiProvider,
          model: settings.aiModels?.[settings.aiProvider],
          ollamaUrl: settings.aiOllamaUrl,
          system: this.system(task),
          text: source.value,
          noKeyText: t("aiNoKey"),
          emptyText: t("aiEmpty"),
        });
        status.textContent = "";
        if (task.kind === "subject") {
          const lines = answer
            .split("\n")
            .map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
            .filter(Boolean);
          for (const line of lines.slice(0, 5)) {
            const pick = html("button", "om-ai-subject", line);
            pick.type = "button";
            pick.addEventListener("click", () => setSubject(line));
            subjects.append(pick);
          }
        } else {
          result.value = answer;
          result.hidden = apply.hidden = copy.hidden = false;
        }
      } catch (e) {
        status.textContent = `${t("aiError")} ${e.name === "AbortError" ? t("aiTimeout") : e.message}`;
      }
      go.textContent = t("aiAgain");
      go.disabled = !source.value.trim();
    });

    apply.addEventListener("click", () => {
      if (!editor) {
        return;
      }
      // If the marked text changed in the meantime, nothing is overwritten.
      if (range && range.toString() !== marked) {
        status.textContent = t("aiChanged");
        return;
      }
      if (range) {
        editor.selection.removeAllRanges();
        editor.selection.addRange(range);
      }
      editor.insertText(result.value);
      panel.hidePopup();
      win.content?.focus?.();
    });
    copy.addEventListener("click", () => {
      Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(result.value);
    });
    options.addEventListener("click", () => {
      panel.hidePopup();
      openSettings();
    });
    close.addEventListener("click", () => panel.hidePopup());
    panel.addEventListener("popuphidden", event => event.target === panel && panel.remove());
    panel.openPopup(anchor, { position: "after_start" });
  },
};
