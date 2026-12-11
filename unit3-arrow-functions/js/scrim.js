/* =========================================================
   scrim.js  -  THE PRACTICE ENGINE
   This file makes the editors, the code replays, the
   console and the "Check my answer" buttons work.
   It works without internet. You do not need to edit it.
   ========================================================= */
(function () {
  "use strict";

  var Scrim = { tests: {} };
  window.Scrim = Scrim;

  var UNIT = (document.body && document.body.dataset.unit) || "scrim";

  /* ---------- saving progress in the browser ---------- */
  var store = {
    get: function (k) {
      try { return localStorage.getItem(UNIT + ":" + k); } catch (e) { return null; }
    },
    set: function (k, v) {
      try { localStorage.setItem(UNIT + ":" + k, v); } catch (e) { /* ignore */ }
    },
    del: function (k) {
      try { localStorage.removeItem(UNIT + ":" + k); } catch (e) { /* ignore */ }
    },
    clearAll: function () {
      try {
        var keys = [];
        for (var i = 0; i < localStorage.length; i++) {
          var key = localStorage.key(i);
          if (key.indexOf(UNIT + ":") === 0) keys.push(key);
        }
        keys.forEach(function (k) { localStorage.removeItem(k); });
      } catch (e) { /* ignore */ }
    }
  };
  Scrim.store = store;

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html !== undefined) n.innerHTML = html;
    return n;
  }
  function sleep(ms) {
    return new Promise(function (r) { setTimeout(r, ms); });
  }

  /* ---------- syntax colours ---------- */
  var KEYWORDS = ("break case catch class continue default do else export " +
    "extends finally for function if import in instanceof new of return " +
    "switch this throw try typeof while async await yield static super " +
    "delete void from get set").split(" ");
  var LITERALS = ["true", "false", "null", "undefined", "NaN", "Infinity"];
  var TOKEN = /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|("(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?|`(?:[^`\\]|\\[\s\S])*`?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)/g;

  function tokens(src, cb) {
    var last = 0, m;
    TOKEN.lastIndex = 0;
    while ((m = TOKEN.exec(src))) {
      if (m.index > last) cb("plain", src.slice(last, m.index));
      if (m[1]) cb("cm", m[1]);
      else if (m[2]) cb("st", m[2]);
      else if (m[3]) cb("nu", m[3]);
      else {
        var w = m[4], kind = "plain";
        if (w === "var") kind = "kw-var";
        else if (w === "let" || w === "const") kind = "kw-decl";
        else if (KEYWORDS.indexOf(w) >= 0) kind = "kw";
        else if (LITERALS.indexOf(w) >= 0) kind = "lit";
        else if (src.charAt(TOKEN.lastIndex) === "(") kind = "fn";
        cb(kind, w);
      }
      last = TOKEN.lastIndex;
    }
    if (last < src.length) cb("plain", src.slice(last));
  }

  function highlight(src) {
    var out = "";
    tokens(src, function (kind, text) {
      if (kind === "plain") { out += esc(text); return; }
      var inner = esc(text);
      if (kind === "st" && text.charAt(0) === "`") {
        inner = inner.replace(/\$\{[^}]*\}?/g, function (x) {
          return '<span class="t-interp">' + x + "</span>";
        });
      }
      out += '<span class="t-' + kind + '">' + inner + "</span>";
    });
    return out + "\n";
  }

  /* code without comments and without the text inside strings,
     so a check like "no var" does not look inside comments */
  function stripCode(src) {
    var out = "";
    tokens(src, function (kind, text) {
      if (kind === "cm") out += text.replace(/[^\n]/g, " ");
      else if (kind === "st") out += text.charAt(0) + text.slice(1).replace(/[^\n]/g, " ");
      else out += text;
    });
    return out;
  }
  Scrim.stripCode = stripCode;

  /* ---------- the code editor ---------- */
  var LINE = 20, PAD = 10;

  function Editor(host, code, opts) {
    opts = opts || {};
    var self = this;
    host.classList.add("ed");
    host.innerHTML = '<div class="ed-gutter" aria-hidden="true"></div>' +
      '<div class="ed-main"><pre class="ed-hl" aria-hidden="true"></pre>' +
      '<textarea class="ed-ta" spellcheck="false" autocapitalize="off" ' +
      'autocomplete="off" autocorrect="off" wrap="off" ' +
      'aria-label="Code editor"></textarea></div>';
    this.host = host;
    this.gutter = host.querySelector(".ed-gutter");
    this.hl = host.querySelector(".ed-hl");
    this.ta = host.querySelector(".ed-ta");
    this.minLines = opts.minLines || 3;
    this.onChange = opts.onChange || null;
    this.onRun = opts.onRun || null;
    this.setReadOnly(!!opts.readOnly);
    this.ta.value = code || "";
    this.refresh();

    this.ta.addEventListener("input", function () {
      self.refresh();
      if (self.onChange) self.onChange(self.ta.value);
    });
    this.ta.addEventListener("scroll", function () {
      self.hl.scrollLeft = self.ta.scrollLeft;
    });
    this.ta.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        if (self.onRun) self.onRun();
        return;
      }
      if (self.ta.readOnly) return;
      if (e.key === "Tab" && !e.shiftKey) {
        e.preventDefault();
        document.execCommand("insertText", false, "  ");
      } else if (e.key === "}") {
        var val = self.ta.value, p = self.ta.selectionStart;
        var ls = val.lastIndexOf("\n", p - 1) + 1;
        if (p === self.ta.selectionEnd && /^ {2,}$/.test(val.slice(ls, p))) {
          e.preventDefault();
          self.ta.setSelectionRange(p - 2, p);
          document.execCommand("insertText", false, "}");
        }
      } else if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
        var v = self.ta.value, pos = self.ta.selectionStart;
        var lineStart = v.lastIndexOf("\n", pos - 1) + 1;
        var indent = v.slice(lineStart, pos).match(/^[ \t]*/)[0];
        if (v.charAt(pos - 1) === "{") indent += "  ";
        e.preventDefault();
        document.execCommand("insertText", false, "\n" + indent);
      }
    });
  }
  Editor.prototype.refresh = function () {
    var v = this.ta.value;
    this.hl.innerHTML = highlight(v);
    var n = Math.max(this.minLines, v.split("\n").length);
    var nums = "";
    for (var i = 1; i <= n; i++) nums += i + "\n";
    this.gutter.textContent = nums;
    var extra = this.ta.scrollWidth > this.ta.clientWidth + 1 ? 14 : 0;
    var h = n * LINE + 2 * PAD + extra;
    this.ta.style.height = h + "px";
    this.hl.style.height = h + "px";
    this.hl.scrollLeft = this.ta.scrollLeft;
  };
  Editor.prototype.get = function () { return this.ta.value; };
  Editor.prototype.set = function (v) { this.ta.value = v; this.refresh(); };
  Editor.prototype.setReadOnly = function (ro) {
    this.ta.readOnly = ro;
    this.host.classList.toggle("ed-readonly", ro);
  };

  /* ---------- show values like the browser console ---------- */
  function fmt(v, depth, top) {
    var t = typeof v;
    if (t === "string") return top ? v : '"' + v + '"';
    if (t === "number" || t === "boolean" || v === undefined || v === null) {
      if (Object.is(v, -0)) return "-0";
      return String(v);
    }
    if (t === "bigint") return v + "n";
    if (t === "symbol") return v.toString();
    if (t === "function") {
      if (/^class\b/.test(Function.prototype.toString.call(v))) {
        return "class " + (v.name || "");
      }
      return "ƒ " + (v.name || "anonymous") + "()";
    }
    if (depth > 3) return Array.isArray(v) ? "[...]" : "{...}";
    if (Array.isArray(v)) {
      return "[" + v.map(function (x) { return fmt(x, depth + 1, false); }).join(", ") + "]";
    }
    var tag = Object.prototype.toString.call(v);
    if (tag === "[object Error]" || (typeof v.name === "string" &&
        typeof v.message === "string" && "stack" in v)) {
      return v.name + ": " + v.message;
    }
    if (tag === "[object Map]") {
      var parts = [];
      v.forEach(function (val, key) {
        parts.push(fmt(key, depth + 1, false) + " => " + fmt(val, depth + 1, false));
      });
      return "Map(" + v.size + ") {" + (parts.length ? " " + parts.join(", ") + " " : "") + "}";
    }
    if (tag === "[object Set]") {
      var items = [];
      v.forEach(function (val) { items.push(fmt(val, depth + 1, false)); });
      return "Set(" + v.size + ") {" + (items.length ? " " + items.join(", ") + " " : "") + "}";
    }
    if (tag === "[object Date]") return String(v);
    if (tag === "[object Promise]") return "Promise {...}";
    var keys;
    try { keys = Object.keys(v); } catch (e) { return String(v); }
    var name = "";
    try {
      var proto = Object.getPrototypeOf(v);
      if (proto && proto.constructor && proto.constructor.name &&
          proto.constructor.name !== "Object") name = proto.constructor.name + " ";
    } catch (e) { /* ignore */ }
    if (!keys.length) return name + "{}";
    return name + "{ " + keys.map(function (k) {
      var key = /^[A-Za-z_$][\w$]*$/.test(k) ? k : '"' + k + '"';
      return key + ": " + fmt(v[k], depth + 1, false);
    }).join(", ") + " }";
  }
  Scrim.format = fmt;

  /* ---------- run code safely in a hidden frame ---------- */
  var MAX_WAIT = 3000;

  function errorName(err, msg) {
    if (err && typeof err.name === "string") return err.name;
    var m = /(\w*Error)/.exec(String(msg || err || ""));
    return m ? m[1] : "Error";
  }

  function run(code) {
    return new Promise(function (resolve) {
      var entries = [], errors = [], live = {}, liveCount = 0, finished = false;
      var frame = document.createElement("iframe");
      frame.setAttribute("aria-hidden", "true");
      frame.style.display = "none";
      document.body.appendChild(frame);
      var w = frame.contentWindow;

      function push(type, args) {
        if (finished) return;
        var text = Array.prototype.map.call(args, function (a) {
          return fmt(a, 0, true);
        }).join(" ");
        entries.push({ type: type, text: text, args: args });
      }
      function onError(err, msg, line) {
        if (finished) return;
        var name = errorName(err, msg);
        var message = err && typeof err.message === "string" ? err.message :
          String(msg || err).replace(/^Uncaught\s+/, "").replace(/^\w*Error:\s*/, "");
        message = message.replace(/^Failed to execute '[^']+' on '[^']+':\s*/, "");
        var text = "Uncaught " + name + ": " + message;
        if (line) text += "   (line " + line + ")";
        errors.push({ name: name, message: message, line: line || null });
        entries.push({ type: "error", text: text, errorName: name });
      }
      function finish(note) {
        if (finished) return;
        if (note) entries.push({ type: "sys", text: note });
        finished = true;
        Object.keys(live).forEach(function (id) {
          try { w.clearTimeout(Number(id)); w.clearInterval(Number(id)); } catch (e) { /* ignore */ }
        });
        setTimeout(function () { frame.remove(); }, 0);
        var lines = entries.filter(function (e) {
          return e.type !== "sys";
        }).map(function (e) {
          return e.type === "error" ? e.errorName : e.text;
        });
        resolve({
          code: code,
          entries: entries,
          errors: errors,
          error: errors.length ? errors[0].name : null,
          lines: lines
        });
      }
      function settleSoon() {
        setTimeout(function () {
          if (!finished && liveCount === 0) finish();
        }, 30);
      }

      var con = {
        log: function () { push("log", arguments); },
        info: function () { push("log", arguments); },
        debug: function () { push("log", arguments); },
        table: function () { push("log", arguments); },
        warn: function () { push("warn", arguments); },
        error: function () { push("error-log", arguments); },
        clear: function () { /* ignore */ }
      };
      try {
        w.console = con;
        var realST = w.setTimeout.bind(w), realCT = w.clearTimeout.bind(w);
        var realSI = w.setInterval.bind(w), realCI = w.clearInterval.bind(w);
        w.setTimeout = function (fn, ms) {
          var rest = Array.prototype.slice.call(arguments, 2);
          var id = realST(function () {
            if (live[id]) { delete live[id]; liveCount--; }
            try {
              if (typeof fn === "function") fn.apply(null, rest);
            } catch (e) { onError(e); }
            settleSoon();
          }, Math.min(Number(ms) || 0, MAX_WAIT));
          live[id] = true; liveCount++;
          return id;
        };
        w.clearTimeout = function (id) {
          if (live[id]) { delete live[id]; liveCount--; settleSoon(); }
          realCT(id);
        };
        w.setInterval = function (fn, ms) {
          var id = realSI(function () {
            try { fn(); } catch (e) { onError(e); }
          }, Math.max(Number(ms) || 0, 10));
          live[id] = true; liveCount++;
          return id;
        };
        w.clearInterval = function (id) {
          if (live[id]) { delete live[id]; liveCount--; settleSoon(); }
          realCI(id);
        };
        w.alert = function (m) { push("log", ["[alert] " + m]); };
        w.prompt = function () { return null; };
        w.confirm = function () { return false; };
        w.onerror = function (msg, src, line, col, err) {
          onError(err, msg, line);
          return true;
        };
        w.onunhandledrejection = function (ev) {
          onError(ev.reason, ev.reason);
        };
        var s = w.document.createElement("script");
        s.textContent = code;
        w.document.documentElement.appendChild(s);
      } catch (e) {
        onError(e);
      }
      settleSoon();
      setTimeout(function () {
        finish("(Stopped: the code was still waiting after " +
          (MAX_WAIT / 1000) + " seconds.)");
      }, MAX_WAIT + 500);
    });
  }
  Scrim.run = run;

  /* ---------- the console panel ---------- */
  function ConsoleView(host) {
    this.host = host;
    host.classList.add("con");
    this.clear();
  }
  ConsoleView.prototype.clear = function (msg) {
    this.host.innerHTML = '<div class="con-head">Console</div>';
    this.body = el("div", "con-body");
    this.host.appendChild(this.body);
    this.body.appendChild(el("div", "con-line con-empty",
      esc(msg || "Press Run (or Ctrl + Enter) to see the output here.")));
  };
  ConsoleView.prototype.show = function (result) {
    this.body.innerHTML = "";
    var self = this;
    if (!result.entries.length) {
      this.body.appendChild(el("div", "con-line con-empty", "(nothing was printed)"));
    }
    result.entries.forEach(function (e) {
      self.body.appendChild(el("div", "con-line con-" + e.type, esc(e.text)));
    });
  };
  ConsoleView.prototype.note = function (text) {
    this.body.appendChild(el("div", "con-line con-sys", esc(text)));
  };

  /* ---------- results object given to every check ---------- */
  function makeResult(r) {
    var src = stripCode(r.code);
    r.src = src;
    r.has = function (re) { return re.test(src); };
    r.count = function (re) {
      var g = new RegExp(re.source, re.flags.indexOf("g") >= 0 ? re.flags : re.flags + "g");
      return (src.match(g) || []).length;
    };
    r.same = function (expected) {
      if (r.lines.length !== expected.length) return false;
      for (var i = 0; i < expected.length; i++) {
        if (String(r.lines[i]).trim() !== String(expected[i]).trim()) return false;
      }
      return true;
    };
    /* how a name is declared: "var", "let", "const" or null */
    r.declared = function (name) {
      var m = new RegExp("\\b(var|let|const)\\s+" + name + "\\b").exec(src);
      return m ? m[1] : null;
    };
    r.declaredAll = function (name) {
      var re = new RegExp("\\b(var|let|const)\\s+" + name + "\\b", "g"), m, out = [];
      while ((m = re.exec(src))) out.push(m[1]);
      return out;
    };
    return r;
  }

  function button(cls, label, title) {
    var b = el("button", "btn-s " + cls, label);
    b.type = "button";
    if (title) b.title = title;
    return b;
  }

  function markDone(id) {
    store.set("done:" + id, "1");
  }
  Scrim.isDone = function (id) { return store.get("done:" + id) === "1"; };

  function readStarter(box) {
    var t = box.querySelector("textarea.starter");
    var code = t ? t.value : "";
    if (t) t.remove();
    return code.replace(/^\n/, "");
  }

  /* ---------- 1. the playground ---------- */
  function setupPlayground(box) {
    var id = box.dataset.id;
    var starter = readStarter(box);
    var saved = store.get("code:" + id);
    var edHost = el("div"), bar = el("div", "bar"), conHost = el("div");
    box.appendChild(edHost); box.appendChild(bar); box.appendChild(conHost);
    var con = new ConsoleView(conHost);
    var timer = null;
    var ed = new Editor(edHost, saved !== null ? saved : starter, {
      minLines: 6,
      onRun: doRun,
      onChange: function (v) {
        clearTimeout(timer);
        timer = setTimeout(function () { store.set("code:" + id, v); }, 300);
      }
    });
    var runB = button("btn-run", "&#9654; Run", "Ctrl + Enter");
    var resetB = button("btn-ghost", "&#8634; Reset");
    bar.appendChild(runB); bar.appendChild(resetB);
    runB.onclick = doRun;
    resetB.onclick = function () {
      ed.set(starter); store.del("code:" + id); con.clear();
    };
    function doRun() {
      runB.disabled = true;
      run(ed.get()).then(function (r) { con.show(r); runB.disabled = false; });
    }
  }

  /* ---------- 2. predict the output ---------- */
  function setupPredict(box) {
    var id = box.dataset.id;
    var code = readStarter(box);
    var opts = box.querySelector(".options");
    var why = box.querySelector(".answer-why");
    var edHost = el("div");
    opts.parentNode.insertBefore(edHost, opts);
    var ed = new Editor(edHost, code, { readOnly: true, minLines: 2 });
    var result = el("div", "predict-result");
    var bar = el("div", "bar hidden");
    var conHost = el("div", "hidden");
    opts.parentNode.insertBefore(result, opts.nextSibling);
    result.parentNode.insertBefore(conHost, result.nextSibling);
    conHost.parentNode.insertBefore(bar, conHost.nextSibling);
    var con = new ConsoleView(conHost);
    var runB = button("btn-run", "&#9654; Run", "Ctrl + Enter");
    var resetB = button("btn-ghost", "&#8634; Reset code");
    bar.appendChild(runB); bar.appendChild(resetB);
    ed.onRun = function () { if (!ed.ta.readOnly) runB.onclick(); };
    runB.onclick = function () {
      runB.disabled = true;
      run(ed.get()).then(function (r) { con.show(r); runB.disabled = false; });
    };
    resetB.onclick = function () { ed.set(code); con.clear(); };

    var buttons = Array.prototype.slice.call(opts.querySelectorAll(".option"));
    var answered = false;
    buttons.forEach(function (b) {
      b.addEventListener("click", function () {
        if (answered) return;
        answered = true;
        buttons.forEach(function (x) { x.disabled = true; });
        run(code).then(function (r) {
          r = makeResult(r);
          var right = null;
          buttons.forEach(function (x) {
            if (r.same(JSON.parse(x.dataset.out))) right = x;
          });
          if (right) right.classList.add("opt-right");
          if (b === right) {
            result.className = "predict-result ok";
            result.innerHTML = "<strong>Correct!</strong> Here is the real output.";
            markDone(id);
          } else {
            b.classList.add("opt-wrong");
            result.className = "predict-result bad";
            result.innerHTML = "<strong>Not this time.</strong> The green answer " +
              "is what really happens. Read the explanation below.";
            store.set("done:" + id, "tried");
          }
          con.show(r);
          conHost.classList.remove("hidden");
          if (why) why.classList.remove("hidden");
          bar.classList.remove("hidden");
          ed.setReadOnly(false);
          bar.insertBefore(el("span", "bar-note",
            "Now you can change the code and run it."), null);
        });
      });
    });
  }

  /* ---------- 3. fix-the-bug, write-it-yourself, challenge ---------- */
  function setupCode(box) {
    var id = box.dataset.id;
    var starter = readStarter(box);
    var saved = store.get("code:" + id);
    var host = box.querySelector(".editor-here") || box;
    var edHost = el("div"), bar = el("div", "bar"), conHost = el("div");
    var checks = el("ul", "checks hidden"), banner = el("div", "banner hidden");
    host.appendChild(edHost); host.appendChild(bar); host.appendChild(conHost);
    host.appendChild(checks); host.appendChild(banner);
    var con = new ConsoleView(conHost);
    var timer = null;
    var ed = new Editor(edHost, saved !== null ? saved : starter, {
      minLines: 6,
      onRun: doRun,
      onChange: function (v) {
        clearTimeout(timer);
        timer = setTimeout(function () { store.set("code:" + id, v); }, 300);
      }
    });
    var runB = button("btn-run", "&#9654; Run", "Ctrl + Enter");
    var checkB = button("btn-check", "&#10003; Check my answer");
    var resetB = button("btn-ghost", "&#8634; Reset");
    bar.appendChild(runB); bar.appendChild(checkB); bar.appendChild(resetB);
    if (Scrim.isDone(id)) {
      bar.appendChild(el("span", "bar-note done-note", "&#10003; You solved this before."));
    }
    runB.onclick = doRun;
    checkB.onclick = doCheck;
    resetB.onclick = function () {
      ed.set(starter); store.del("code:" + id); con.clear();
      checks.classList.add("hidden"); banner.classList.add("hidden");
    };
    function doRun() {
      runB.disabled = true;
      run(ed.get()).then(function (r) { con.show(r); runB.disabled = false; });
    }
    function doCheck() {
      checkB.disabled = true;
      run(ed.get()).then(function (r) {
        r = makeResult(r);
        con.show(r);
        var list = Scrim.tests[id] || [];
        var passed = 0;
        checks.innerHTML = "";
        list.forEach(function (t) {
          var ok = false;
          try { ok = !!t[1](r); } catch (e) { ok = false; }
          if (ok) passed++;
          checks.appendChild(el("li", ok ? "pass" : "fail",
            (ok ? "&#10003; " : "&#10007; ") + t[0]));
        });
        checks.classList.remove("hidden");
        banner.classList.remove("hidden");
        if (list.length && passed === list.length) {
          banner.className = "banner ok";
          banner.innerHTML = "<strong>Well done!</strong> All " + passed +
            " checks passed.";
          markDone(id);
        } else {
          banner.className = "banner bad";
          banner.innerHTML = passed + " of " + list.length +
            " checks passed. Read the red lines, fix your code and check again.";
        }
        checkB.disabled = false;
      });
    }
  }

  /* ---------- 4. the code replay ---------- */
  var CANCEL = { cancelled: true };

  function applyInstant(value, step) {
    if (typeof step.set === "string") value = step.set;
    if (typeof step.del === "string") {
      var i = value.indexOf(step.del);
      if (i >= 0) value = value.slice(0, i) + value.slice(i + step.del.length);
    }
    if (step.replace) {
      var j = value.indexOf(step.replace[0]);
      if (j >= 0) {
        value = value.slice(0, j) + step.replace[1] + value.slice(j + step.replace[0].length);
      }
    }
    if (typeof step.type === "string") {
      var at = insertPos(value, step);
      value = value.slice(0, at) + step.type + value.slice(at);
    }
    return value;
  }
  function insertPos(value, step) {
    if (typeof step.after === "string") {
      var k = value.indexOf(step.after);
      if (k >= 0) return k + step.after.length;
    }
    return value.length;
  }

  function Replay(box) {
    var self = this;
    this.box = box;
    var data = JSON.parse(box.querySelector("script[type='application/json']").textContent);
    this.steps = data.steps;
    this.start = data.start || "";
    this.snaps = [this.start];
    var v = this.start;
    this.steps.forEach(function (s) { v = applyInstant(v, s); self.snaps.push(v); });

    this.capBox = el("div", "rp-caption");
    this.capBox.innerHTML = '<span class="rp-count">Code replay</span>' +
      '<span class="rp-text">Press <strong>Play</strong> to watch the code ' +
      "being written" + (this.steps.some(function (s) { return s.audio; }) ?
      " and hear it explained (use headphones)" : "") +
      ". You can pause at any time and change the code yourself.</span>";
    var edHost = el("div");
    this.ctrl = el("div", "bar rp-ctrl");
    var conHost = el("div");
    box.appendChild(this.capBox);
    box.appendChild(edHost);
    box.appendChild(this.ctrl);
    box.appendChild(conHost);
    this.ed = new Editor(edHost, this.start, {
      minLines: Math.max(4, this.snaps[this.snaps.length - 1].split("\n").length),
      onRun: function () { self.runNow(); }
    });
    this.con = new ConsoleView(conHost);

    this.playB = button("btn-play", "&#9654; Play");
    this.restartB = button("btn-ghost", "&#9198; Restart");
    this.speedB = button("btn-ghost", "Speed 1x", "Change the speed");
    this.hasAudio = this.steps.some(function (s) { return !!s.audio; });
    this.soundB = button("btn-ghost btn-sound", "", "Turn the voice on or off");
    this.runB = button("btn-run", "&#9654; Run code", "Ctrl + Enter");
    this.dots = el("span", "rp-dots");
    var ctrls = [this.playB, this.restartB, this.speedB];
    if (this.hasAudio) ctrls.push(this.soundB);
    ctrls.concat([this.dots, this.runB]).forEach(function (b) {
      self.ctrl.appendChild(b);
    });
    this.steps.forEach(function (s, i) {
      var d = button("rp-dot", String(i + 1), s.caption ? s.caption.replace(/<[^>]+>/g, "") : "");
      d.onclick = function () { self.jump(i); };
      self.dots.appendChild(d);
    });

    var tr = el("details", "rp-transcript");
    var html = "<summary>Read all the steps as text</summary><ol>";
    this.steps.forEach(function (s) {
      html += "<li>" + (s.caption || "") +
        (s.say ? '<p class="rp-say">' + esc(s.say) + "</p>" : "") + "</li>";
    });
    tr.innerHTML = html + "</ol>";
    box.appendChild(tr);

    this.speeds = [1, 1.5, 2, 0.75];
    this.speedIdx = 0;
    this.state = "idle";      // idle | playing | paused | ended
    this.index = 0;
    this.token = 0;
    this.expected = this.start;

    this.playB.onclick = function () {
      if (self.state === "playing") self.pause();
      else if (self.state === "paused") self.resume();
      else self.jump(self.state === "ended" ? 0 : self.index);
    };
    this.restartB.onclick = function () { self.jump(0); };
    this.speedB.onclick = function () {
      self.speedIdx = (self.speedIdx + 1) % self.speeds.length;
      self.speedB.textContent = "Speed " + self.speeds[self.speedIdx] + "x";
      self.audio.playbackRate = Math.min(16, self.speed());
    };
    this.runB.onclick = function () { self.runNow(); };

    /* voice-over: one audio file per step */
    Replay.all.push(this);
    this.audio = new Audio();
    this.audio.preload = "auto";
    this.audioDone = true;
    this.audio.addEventListener("ended", function () { self.audioDone = true; });
    this.audio.addEventListener("error", function () { self.audioDone = true; });
    this.setSoundLabel();
    this.soundB.onclick = function () {
      store.set("sound", Replay.muted() ? "on" : "off");
      document.querySelectorAll(".btn-sound").forEach(function (b) {
        b.innerHTML = Replay.muted() ? "&#128263; Voice off" : "&#128266; Voice on";
      });
      if (Replay.muted()) { self.audio.pause(); self.audioDone = true; }
    };
    this.ed.ta.addEventListener("focus", function () {
      if (self.state === "playing") self.pause();
    });
  }
  /* add ?fast to the page address to test replays quickly */
  var FAST = /[?&]fast\b/.test(location.search) ? 25 : 1;
  Replay.prototype.speed = function () { return this.speeds[this.speedIdx] * FAST; };
  Replay.all = [];
  Replay.muted = function () { return store.get("sound") === "off"; };
  Replay.prototype.setSoundLabel = function () {
    this.soundB.innerHTML = Replay.muted() ? "&#128263; Voice off" : "&#128266; Voice on";
  };
  Replay.prototype.startAudio = function (i) {
    var s = this.steps[i], self = this;
    this.audio.pause();
    this.audioDone = true;
    if (!s.audio || Replay.muted()) return false;
    this.audioDone = false;
    this.audio.src = s.audio;
    this.audio.playbackRate = Math.min(16, this.speed());
    this.audio.preservesPitch = true;
    var p = this.audio.play();
    if (p && p.catch) p.catch(function () { self.audioDone = true; });
    return true;
  };
  Replay.prototype.stopAudio = function () {
    this.audio.pause();
    this.audioDone = true;
  };
  Replay.prototype.waitAudio = async function (token) {
    while (!this.audioDone) {
      await this.gate(token);
      await sleep(60);
    }
    await this.gate(token);
  };
  Replay.prototype.setCaption = function (i, extra) {
    var s = this.steps[i];
    this.capBox.innerHTML = '<span class="rp-count">Step ' + (i + 1) + " of " +
      this.steps.length + '</span><span class="rp-text">' + (s.caption || "") +
      (extra || "") + "</span>";
    var dots = this.dots.children;
    for (var k = 0; k < dots.length; k++) {
      dots[k].classList.toggle("on", k === i);
      dots[k].classList.toggle("seen", k < i);
    }
  };
  Replay.prototype.setPlayLabel = function () {
    var map = {
      idle: "&#9654; Play", playing: "&#10074;&#10074; Pause",
      paused: "&#9654; Continue", ended: "&#8634; Watch again"
    };
    this.playB.innerHTML = map[this.state];
    this.box.classList.toggle("is-playing", this.state === "playing");
  };
  Replay.prototype.gate = async function (token) {
    while (this.state === "paused" && token === this.token) {
      await new Promise(function (r) { setTimeout(r, 60); });
    }
    if (token !== this.token) throw CANCEL;
  };
  Replay.prototype.wait = async function (ms, token) {
    var end = Date.now() + ms;
    while (Date.now() < end || this.state === "paused") {
      await this.gate(token);
      await sleep(Math.min(60, Math.max(5, end - Date.now())));
    }
    await this.gate(token);
  };
  Replay.prototype.pause = function () {
    if (this.state !== "playing") return;
    this.state = "paused";
    this.expected = this.ed.get();
    this.audio.pause();
    this.setPlayLabel();
  };
  Replay.prototype.resume = function () {
    if (this.ed.get() !== this.expected) {
      this.ed.set(this.expected);
      this.con.note("Your changes were put away so the replay can go on. " +
        "Pause again to edit.");
    }
    this.state = "playing";
    if (!this.audioDone && !Replay.muted()) {
      var self = this, p = this.audio.play();
      if (p && p.catch) p.catch(function () { self.audioDone = true; });
    }
    this.setPlayLabel();
  };
  Replay.prototype.jump = function (i) {
    this.token++;
    this.stopAudio();
    var me = this;
    Replay.all.forEach(function (r) { if (r !== me) r.pause(); });
    this.index = i;
    this.ed.set(this.snaps[i]);
    this.con.clear();
    this.state = "playing";
    this.setPlayLabel();
    this.play(this.token);
  };
  Replay.prototype.typeText = async function (text, pos, token) {
    for (var c = 0; c < text.length; c++) {
      await this.gate(token);
      var v = this.ed.get();
      this.ed.set(v.slice(0, pos) + text.charAt(c) + v.slice(pos));
      pos++;
      var ch = text.charAt(c);
      var d = ch === "\n" ? 110 : (ch === " " ? 18 : 34);
      await sleep(d / this.speed());
    }
    return pos;
  };
  Replay.prototype.deleteText = async function (pos, len, token) {
    for (var c = 0; c < len; c++) {
      await this.gate(token);
      var v = this.ed.get();
      this.ed.set(v.slice(0, pos + len - c - 1) + v.slice(pos + len - c));
      await sleep(22 / this.speed());
    }
  };
  Replay.prototype.runNow = async function () {
    if (this.state === "playing") this.pause();
    this.runB.disabled = true;
    var r = await run(this.ed.get());
    this.con.show(r);
    this.runB.disabled = false;
  };
  Replay.prototype.play = async function (token) {
    try {
      for (var i = this.index; i < this.steps.length; i++) {
        var s = this.steps[i];
        this.index = i;
        this.setCaption(i);
        await this.wait(350 / this.speed(), token);
        var voiced = this.startAudio(i);
        if (this.ed.get() !== this.snaps[i]) this.ed.set(this.snaps[i]);
        if (typeof s.set === "string") this.ed.set(s.set);
        if (typeof s.del === "string") {
          var di = this.ed.get().indexOf(s.del);
          if (di >= 0) await this.deleteText(di, s.del.length, token);
        }
        if (s.replace) {
          var ri = this.ed.get().indexOf(s.replace[0]);
          if (ri >= 0) {
            this.ed.hl.classList.add("flash");
            await this.wait(250 / this.speed(), token);
            this.ed.hl.classList.remove("flash");
            await this.deleteText(ri, s.replace[0].length, token);
            await this.typeText(s.replace[1], ri, token);
          }
        }
        if (typeof s.type === "string") {
          await this.typeText(s.type, insertPos(this.ed.get(), s), token);
        }
        if (s.run) {
          await this.wait(250 / this.speed(), token);
          var r = await run(this.ed.get());
          if (token !== this.token) throw CANCEL;
          this.con.show(r);
          document.dispatchEvent(new CustomEvent("scrim-run", {
            detail: { id: this.box.dataset.id, step: i + 1, lines: r.lines,
              text: r.entries.map(function (e) { return e.text; }) }
          }));
        }
        var text = (s.caption || "").replace(/<[^>]+>/g, "");
        var hold = typeof s.wait === "number" ? s.wait : 1200 + text.length * 30;
        if (voiced) {
          /* the step ends when its voice-over ends */
          await this.waitAudio(token);
          hold = Replay.muted() ? hold : 600;
        }
        await this.wait(hold / this.speed(), token);
        this.index = i + 1;
        if (s.pause && i < this.steps.length - 1) {
          this.state = "paused";
          this.expected = this.ed.get();
          this.setPlayLabel();
          this.setCaption(i, ' <em class="rp-think">Paused. Think about it, then ' +
            "press Continue.</em>");
          await this.gate(token);
        }
      }
      this.state = "ended";
      this.setPlayLabel();
      this.capBox.innerHTML = '<span class="rp-count">Finished</span>' +
        '<span class="rp-text">Now it is your turn. Change the code and press ' +
        "<strong>Run code</strong>. Press <strong>Watch again</strong> to see " +
        "the replay from the start.</span>";
      var dots = this.dots.children;
      for (var k = 0; k < dots.length; k++) {
        dots[k].classList.remove("on");
        dots[k].classList.add("seen");
      }
    } catch (e) {
      if (e !== CANCEL) throw e;
    }
  };

  /* ---------- index page: progress for each page ---------- */
  function setupProgress() {
    document.querySelectorAll("[data-exercises]").forEach(function (n) {
      var ids = n.dataset.exercises.split(/\s+/).filter(Boolean);
      var done = ids.filter(function (id) { return store.get("done:" + id); }).length;
      n.textContent = done + " of " + ids.length + " done";
      n.classList.toggle("all-done", done === ids.length);
    });
    var reset = document.querySelector(".reset-progress");
    if (reset) {
      reset.onclick = function () {
        if (reset.dataset.armed) {
          store.clearAll();
          setupProgress();
          reset.textContent = "Progress cleared.";
          delete reset.dataset.armed;
        } else {
          reset.dataset.armed = "1";
          reset.textContent = "Click again to clear ALL your saved code and progress";
        }
      };
    }
  }

  function init() {
    document.querySelectorAll(".replay").forEach(function (b) { new Replay(b); });
    document.querySelectorAll(".playground").forEach(setupPlayground);
    document.querySelectorAll(".predict").forEach(setupPredict);
    document.querySelectorAll(".code-task").forEach(setupCode);
    setupProgress();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    setTimeout(init, 0);
  }
})();
