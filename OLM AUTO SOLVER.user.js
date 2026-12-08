// ==UserScript==
// @name         OLM AUTO SOLVER
// @namespace    olm-auto-solver
// @version      17.1.0
// @description  Gộp 2 tool & fix all lỗi: tự động giải toàn bộ dạng bài OLM — Trắc nghiệm (1/nhiều đáp án), Đúng/Sai, Điền từ gõ chữ, Điền từ kéo thả, Ô trống dạng nút ? (some/any), Dropdown chọn theo nội dung, Nối cột (UI cũ + mới), Sắp xếp thứ tự, Sắp xếp từ thành câu, Phân nhóm, Chọn câu/từ sai trong từng câu, Điền bảng & dạng Video (xem tự nhiên 1x KHÔNG tua + tự giải câu hỏi). Nhớ tiến độ: dừng rồi bấm làm tiếp sẽ chạy tiếp câu kế, không làm lại từ câu 1. Có nút Xóa lịch sử làm bài để làm lại từ đầu.
// @author       OLM Auto Solver (merge & rebuild)
// @match        *://olm.vn/*
// @match        *://*.olm.vn/*
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @grant        GM_addElement
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @connect      *
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';
  if (window.__OLM_AUTO_SOLVER__) return;
  window.__OLM_AUTO_SOLVER__ = true;

  const UW = (typeof unsafeWindow !== 'undefined') ? unsafeWindow : window;
  const XOR_KEY = '1047823200';
  const SCRIPT_VERSION = '17.1.0';
  const PANEL_SEL = '#olm-auto-solver-panel, #oas-bubble';
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /* ==========================================================================
     1. CHẶN SỚM DỮ LIỆU API, HOOK NGỮ CẢNH TRANG & TRÌNH PHÁT YOUTUBE
        (Phần hook từ file olm_v18 — đã BỎ hoàn toàn mã QR, xác thực thanh
         toán, server bản quyền và engine tải từ ngoài; tool chạy độc lập)
     ========================================================================== */
  const CAPTURED_JSON = [];
  const HOOKED_CONTENTS = [];
  UW.__THT_CAPTURED__ = CAPTURED_JSON;
  UW.__qlib = UW.__qlib || {};
  UW.__OLM_YT_PLAYERS__ = UW.__OLM_YT_PLAYERS__ || [];

  try {
    const origAlert = UW.alert.bind(UW);
    UW.alert = function (msg) {
      if (window.__OLM_IS_AUTO_RUNNING__ && /đã nộp rồi|hoàn thành/i.test(String(msg))) return;
      return origAlert(msg);
    };
  } catch (e) {}

  // Hook chạy trong NGỮ CẢNH TRANG (từ file 1, giữ nguyên logic bắt data):
  // - bắt mọi response XHR/fetch, nhặt các trường "content" dạng base64 → postMessage OLM_Q
  // - gửi toàn bộ object data_cate của trang → postMessage OLM_CD
  const PAGE_HOOK = `(() => {
      if (window.__h) return; window.__h = true;
      const pj = t => { try { return JSON.parse(t); } catch { return null; } };
      const ib = s => typeof s === 'string' && s.length > 16 && /^[A-Za-z0-9+\\/=]+$/.test(s);
      const cl = (o, r) => { if (!o) return; if (Array.isArray(o)) { o.forEach(x => cl(x, r)); return; } if (typeof o === 'object') Object.entries(o).forEach(([k, v]) => { if (k === 'content' && ib(v)) r.push(v); cl(v, r); }); };
      const ps = (m, t) => { const j = pj(t); if (!j) return; const c = []; cl(j, c); if (c.length) window.postMessage({ type: 'OLM_Q', meta: m, contents: c }, '*'); };
      const xo = XMLHttpRequest.prototype.open, xs = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function(m, u, ...r) { this._m = { method: m, url: u }; try { this.addEventListener('load', () => { if (this.responseType && this.responseType !== 'text') return; ps(this._m, this.responseText || ''); }); } catch {} return xo.call(this, m, u, ...r); };
      XMLHttpRequest.prototype.send = function(b) { return xs.call(this, b); };
      const of = window.fetch;
      window.fetch = function(i, init) { const u = typeof i === 'string' ? i : i?.url || ''; const p = of(i, init); p.then(r => { try { r.clone().text().then(t => ps({ url: u }, t)).catch(()=>{}); } catch {} }).catch(()=>{}); return p; };
      const sc = () => { try { if (typeof data_cate !== 'undefined') window.postMessage({ type: 'OLM_CD', d: JSON.parse(JSON.stringify(data_cate)) }, '*'); } catch {} };
      sc(); setTimeout(sc, 1500); setTimeout(sc, 4000);
      setTimeout(sc, 8000); setTimeout(sc, 15000); setTimeout(sc, 25000);
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(sc, 800));
    })();`;

  function injectPageHook() {
    let el = null;
    try { el = GM_addElement('script', { textContent: PAGE_HOOK }); } catch (e) {}
    if (!el) {
      try {
        el = document.createElement('script');
        el.textContent = PAGE_HOOK;
        (document.head || document.documentElement).appendChild(el);
      } catch (e) {
        return false;
      }
    }
    // gỡ thẻ script khỏi DOM sau khi inject (tránh bị dump engine)
    try { if (el && el.parentNode) el.parentNode.removeChild(el); } catch (e) {}
    try { if (el && typeof el.remove === 'function') el.remove(); } catch (e) {}
    return true;
  }
  injectPageHook();

  // Thu dữ liệu do PAGE_HOOK gửi lên
  window.addEventListener('message', ev => {
    try {
      const d = ev.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'OLM_CD' && d.d && typeof d.d === 'object') {
        CAPTURED_JSON.push(d.d);
        if (CAPTURED_JSON.length > 180) CAPTURED_JSON.shift();
      } else if (d.type === 'OLM_Q' && Array.isArray(d.contents)) {
        d.contents.slice(0, 40).forEach(c => {
          const html = smartDecodeContent(c);
          if (html && html.length > 8) {
            HOOKED_CONTENTS.push({ id: 'hook_' + HOOKED_CONTENTS.length, q_type: 0, content: html, json_content: '' });
            if (HOOKED_CONTENTS.length > 120) HOOKED_CONTENTS.shift();
          }
        });
      }
    } catch (e) {}
  });

  function hookYouTubeAPI(ytObj) {
    if (!ytObj || typeof ytObj.Player !== 'function' || ytObj.Player.__oasHooked) return;
    const OrigPlayer = ytObj.Player;
    function WrappedPlayer(el, opts) {
      const inst = new OrigPlayer(el, opts);
      try { UW.__OLM_YT_PLAYERS__.push(inst); } catch (e) {}
      return inst;
    }
    WrappedPlayer.prototype = OrigPlayer.prototype;
    Object.setPrototypeOf(WrappedPlayer, OrigPlayer);
    WrappedPlayer.__oasHooked = true;
    try { ytObj.Player = WrappedPlayer; } catch (e) {}
  }

  try {
    let _yt = UW.YT;
    if (_yt) hookYouTubeAPI(_yt);
    Object.defineProperty(UW, 'YT', {
      configurable: true,
      get() { return _yt; },
      set(val) {
        _yt = val;
        hookYouTubeAPI(val);
      }
    });
  } catch (e) {}

  function savePayload(raw) {
    try {
      if (!raw || typeof raw !== 'string' || raw.length > 8000000) return;
      const ch = raw.trim().charAt(0);
      if (ch !== '{' && ch !== '[') return;
      CAPTURED_JSON.push(JSON.parse(raw));
      if (CAPTURED_JSON.length > 180) CAPTURED_JSON.shift();
    } catch (e) {}
  }

  if (UW.fetch && !UW.fetch.__oasHooked) {
    const origFetch = UW.fetch;
    UW.fetch = function () {
      const p = origFetch.apply(this, arguments);
      p.then(res => {
        try { res.clone().text().then(savePayload, () => {}); } catch (e) {}
      }, () => {});
      return p;
    };
    UW.fetch.__oasHooked = true;
  }

  if (UW.XMLHttpRequest && UW.XMLHttpRequest.prototype && !UW.XMLHttpRequest.prototype.send.__oasHooked) {
    const origSend = UW.XMLHttpRequest.prototype.send;
    UW.XMLHttpRequest.prototype.send = function () {
      this.addEventListener('load', function () {
        try { savePayload(this.responseText); } catch (e) {}
      });
      return origSend.apply(this, arguments);
    };
    UW.XMLHttpRequest.prototype.send.__oasHooked = true;
  }

  try {
    const origLog = UW.console.log.bind(UW.console);
    UW.console.log = function () {
      for (let i = 0; i < arguments.length; i++) {
        const a = arguments[i];
        if (a && typeof a === 'object' && (a.id_quiz != null || a.id != null)) {
          UW.__qlib[String(a.id_quiz ?? a.id)] = a;
        }
      }
      return origLog.apply(null, arguments);
    };
  } catch (e) {}

  /* ==========================================================================
     2. GIẢI MÃ, CHUẨN HÓA VĂN BẢN, HÌNH ẢNH & MÔ PHỎNG TƯƠNG TÁC
     ========================================================================== */
  function xorDecode(b64) {
    if (!b64) return '';
    try {
      const bin = atob(String(b64));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i) ^ XOR_KEY.charCodeAt(i % XOR_KEY.length);
      }
      return new TextDecoder('utf-8').decode(bytes);
    } catch (e) {
      return String(b64);
    }
  }

  function smartDecodeContent(val) {
    if (!val) return '';
    if (typeof val === 'object') return JSON.stringify(val);
    const s = String(val).trim();
    if (s.startsWith('<') || s.startsWith('{') || s.startsWith('[')) return s;
    const dec = xorDecode(s);
    if (dec && (dec.includes('<') || dec.includes('{') || dec.includes('['))) return dec;
    try {
      const plainB64 = new TextDecoder('utf-8').decode(Uint8Array.from(atob(s), c => c.charCodeAt(0)));
      if (plainB64.includes('<') || plainB64.includes('{') || plainB64.includes('[')) return plainB64;
    } catch (e) {}
    return dec || s;
  }

  function safeStringify(o) {
    try { return JSON.stringify(o); } catch (e) { return ''; }
  }

  const clean = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

  function isBlankEmpty(val) {
    const t = clean(val);
    return t === '' || t === '?';
  }

  function stripOptionPrefix(s) {
    return clean(s).replace(/^\s*[a-zA-Z0-9]\s*[\.\)\:]\s*/, '').trim();
  }

  function normalize(s) {
    return stripOptionPrefix(s).toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/g, 'd')
      .replace(/[\u2212\u2013\u2014\u2015]/g, '-')
      .replace(/[×⋅]/g, '*').replace(/÷/g, '/')
      .replace(/\\(?:d|t)?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2')
      .replace(/\\[a-z]+/g, '')
      .replace(/[{}[\]$.,;:!?'"’‘“”]/g, '')
      .replace(/\s+/g, '');
  }

  function similarity(a, b) {
    if (!a || !b) return 0;
    if (String(a).startsWith('[img:') || String(b).startsWith('[img:')) {
      return String(a).toLowerCase() === String(b).toLowerCase() ? 1 : 0;
    }
    const na = normalize(a), nb = normalize(b);
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    if (na.length < 2 || nb.length < 2) return 0;
    const bigrams = str => {
      const m = new Map();
      for (let i = 0; i < str.length - 1; i++) {
        const bg = str.slice(i, i + 2);
        m.set(bg, (m.get(bg) || 0) + 1);
      }
      return m;
    };
    const A = bigrams(na), B = bigrams(nb);
    let inter = 0, sa = 0, sb = 0;
    A.forEach((v, k) => { sa += v; if (B.has(k)) inter += Math.min(v, B.get(k)); });
    B.forEach(v => { sb += v; });
    return (2 * inter) / (sa + sb);
  }

  function katexText(node) {
    if (!node) return '';
    if (node instanceof ShadowRoot || node.nodeType === 11) {
      return [...node.childNodes].map(katexText).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    }
    if (node.nodeType === 3) {
      return clean(node.textContent);
    }
    if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) {
      return clean(node.textContent || '');
    }
    if (typeof node.cloneNode !== 'function') {
      return clean(node.textContent || '');
    }
    let clone;
    try { clone = node.cloneNode(true); } catch (e) { return clean(node.textContent || ''); }
    // FIX: lỗi "clone.querySelectorAll is not a function" (clone có thể là DocumentType/Comment/Attr)
    if (!clone || typeof clone.querySelectorAll !== 'function') {
      return clean(node.textContent || '');
    }
    clone.querySelectorAll('.mark, .katex-mathml, script, style, #olm-auto-solver-panel').forEach(el => el.remove());
    clone.querySelectorAll('.katex').forEach(k => {
      const ann = k.querySelector('annotation[encoding="application/x-tex"]');
      k.replaceWith(document.createTextNode(ann ? ann.textContent : k.textContent));
    });
    return clean(clone.textContent);
  }

  function getOptionSignature(node) {
    if (!node) return '';
    const txt = stripOptionPrefix(katexText(node));
    const imgs = (typeof node.querySelectorAll === 'function' ? [...node.querySelectorAll('img')] : [])
      .map(img => (img.getAttribute('src') || img.src || '').replace(/^https?:\/\/[^/]+/i, '').split('?')[0].trim())
      .filter(Boolean);
    if (txt && imgs.length) return `${txt} [img:${imgs.join(',')}]`;
    if (imgs.length) return `[img:${imgs.join(',')}]`;
    return txt;
  }

  function getAllRoots() {
    const roots = [], seen = new Set();
    const walk = r => {
      if (!r || seen.has(r)) return;
      seen.add(r);
      roots.push(r);
      try {
        const all = r.querySelectorAll('*');
        for (let i = 0; i < all.length; i++) {
          if (all[i].shadowRoot) walk(all[i].shadowRoot);
          if (all[i].tagName === 'IFRAME') {
            try { const fd = all[i].contentDocument; if (fd) walk(fd); } catch (e) {}
          }
        }
      } catch (e) {}
    };
    walk(document);
    return roots;
  }

  function queryAllDeep(sel) {
    const res = [];
    getAllRoots().forEach(r => {
      try { res.push(...r.querySelectorAll(sel)); } catch (e) {}
    });
    return res;
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    try {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return false;
      const st = getComputedStyle(el);
      return st.display !== 'none' && st.visibility !== 'hidden' && st.opacity !== '0';
    } catch (e) {
      return true;
    }
  }

  function getPageView(el) {
    try { return el?.ownerDocument?.defaultView || UW; } catch (e) { return undefined; }
  }

  function triggerClick(el) {
    if (!el) return;
    try { el.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (e) {}
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const view = getPageView(el);
    const PageMouse = view?.MouseEvent || MouseEvent;
    const PagePointer = view?.PointerEvent || (typeof PointerEvent !== 'undefined' ? PointerEvent : PageMouse);

    ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(type => {
      try {
        const Ctor = type.startsWith('pointer') ? PagePointer : PageMouse;
        el.dispatchEvent(new Ctor(type, {
          bubbles: true, cancelable: true, composed: true, clientX: cx, clientY: cy, button: 0
        }));
      } catch (e) {}
    });
    try { if (typeof el.click === 'function') el.click(); } catch (e) {}
    try { if (UW.jQuery) UW.jQuery(el).trigger('click'); } catch (e) {}
  }

  async function simulateNativeDrag(src, dst) {
    if (!src || !dst) return;
    try { src.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (e) {}
    await sleep(25);

    const r1 = src.getBoundingClientRect();
    const r2 = dst.getBoundingClientRect();
    const x1 = r1.left + r1.width / 2, y1 = r1.top + r1.height / 2;
    const x2 = r2.left + r2.width / 2, y2 = r2.top + r2.height / 2;
    const targetY = y1 > y2 ? r2.top + 3 : r2.bottom - 3;

    const view = getPageView(src);
    const PageMouse = view?.MouseEvent || MouseEvent;
    const PagePointer = view?.PointerEvent || (typeof PointerEvent !== 'undefined' ? PointerEvent : PageMouse);

    const fire = (target, type, x, y, buttons) => {
      try {
        target.dispatchEvent(new PageMouse(type, {
          bubbles: true, cancelable: true, composed: true,
          clientX: x, clientY: y, button: 0, buttons: buttons, which: 1
        }));
      } catch (e) {}
      try {
        target.dispatchEvent(new PagePointer(type.replace('mouse', 'pointer'), {
          bubbles: true, cancelable: true, composed: true,
          clientX: x, clientY: y, button: 0, buttons: buttons, pointerId: 1, pointerType: 'mouse'
        }));
      } catch (e) {}
    };

    fire(src, 'mousedown', x1, y1, 1);
    await sleep(30);
    for (let i = 1; i <= 8; i++) {
      const cx = x1 + ((x2 - x1) * i) / 8;
      const cy = y1 + ((targetY - y1) * i) / 8;
      fire(document, 'mousemove', cx, cy, 1);
      await sleep(15);
    }
    fire(dst, 'mouseup', x2, targetY, 0);
    fire(src, 'mouseup', x2, targetY, 0);
    await sleep(35);
  }

  function fillInputValue(el, rawValue) {
    if (!el) return;
    let val = clean(rawValue);
    if (val.includes('||')) val = val.split('||')[0].trim();

    try { el.focus(); } catch (e) {}
    const isEditable = el.isContentEditable || el.getAttribute('contenteditable') != null;

    if (isEditable) {
      el.textContent = val;
    } else if ('value' in el) {
      const proto = Object.getPrototypeOf(el);
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, val);
      else el.value = val;
    } else {
      el.textContent = val;
    }

    ['keydown', 'keypress', 'beforeinput', 'input', 'change', 'keyup', 'focusout', 'blur'].forEach(evName => {
      try {
        const ev = (evName === 'beforeinput' || evName === 'input')
          ? new InputEvent(evName, { bubbles: true, cancelable: true, composed: true, data: val, inputType: 'insertText' })
          : new Event(evName, { bubbles: true, cancelable: true, composed: true });
        el.dispatchEvent(ev);
      } catch (e) {
        try { el.dispatchEvent(new Event(evName, { bubbles: true, cancelable: true })); } catch (e2) {}
      }
    });
    try {
      if (UW.jQuery) UW.jQuery(el).val(val).trigger('input').trigger('change').trigger('keyup').trigger('blur');
    } catch (e) {}
  }

  // Bấm chọn đáp án trong popup/dropdown hiện ra cạnh 1 phần tử (ô "?" hoặc từ vừa click)
  async function clickAnswerChipNear(anchorEl, answerText) {
    if (!anchorEl || !answerText) return false;
    const want = normalize(answerText);
    if (!want) return false;
    const a = anchorEl.getBoundingClientRect();
    const chips = queryAllDeep('li, button, span, div, a, p, td').filter(el => {
      if (!isVisible(el) || el.closest(PANEL_SEL) || isInsideSolutionArea(el)) return false;
      if (el === anchorEl || anchorEl.contains(el) || el.contains(anchorEl)) return false;
      const t = clean(el.textContent);
      if (!t || t.length > answerText.length + 12) return false;
      if (normalize(t) !== want) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 12 || r.height < 12 || r.height > 300 || r.width > 800) return false;
      if (Math.abs(r.top - a.top) > 420 || Math.abs(r.left - a.left) > 800) return false;
      return true;
    });
    if (!chips.length) return false;
    const leaf = chips.filter(c => c.children.length === 0);
    const pool = leaf.length ? leaf : chips;
    pool.sort((x, y) => {
      const rx = x.getBoundingClientRect(), ry = y.getBoundingClientRect();
      return (rx.width * rx.height) - (ry.width * ry.height);
    });
    const chip = pool[0];
    chip.style.outline = '3px solid #16a34a';
    triggerClick(chip);
    await sleep(120);
    return true;
  }

  // FIX: chọn đáp án trong <select> theo NỘI DUNG hiển thị (vd "châu Á") —
  // gán sel.value trực tiếp sẽ hỏng vì option value thường là id, không phải chữ
  function setSelectValueByText(sel, wantText) {
    const want = normalize(wantText);
    if (!want || !sel || !sel.options) return false;
    const opts = [...sel.options].map(o => ({ o, t: normalize(clean(o.textContent)) })).filter(x => x.t);
    if (!opts.length) return false;
    let pick = opts.find(x => x.t === want) ||
               opts.find(x => x.t.length >= 2 && want.length >= 2 && (x.t.includes(want) || want.includes(x.t)));
    if (!pick) {
      let bestSim = 0, bestX = null;
      opts.forEach(x => { const s = similarity(x.t, want); if (s > bestSim) { bestSim = s; bestX = x; } });
      if (bestSim >= 0.7) pick = bestX;
    }
    if (!pick) return false;
    try {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      if (setter) setter.call(sel, pick.o.value); else sel.value = pick.o.value;
    } catch (e) { sel.value = pick.o.value; }
    sel.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    sel.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    try { if (UW.jQuery) UW.jQuery(sel).val(pick.o.value).trigger('change'); } catch (e) {}
    return pick.o.value;
  }

  /* ==========================================================================
     3. LẤY ID CÂU HỎI & BÓC TÁCH ĐÁP ÁN TỪ API HOẶC DỮ LIỆU NHÚNG (PRACTICE V2)
     ========================================================================== */
  function getCsrf() {
    const m = document.querySelector('meta[name="csrf-token"]');
    if (m?.content) return m.content;
    const c = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/);
    return c ? decodeURIComponent(c[1]) : '';
  }

  function harvestLocalQuestionObjects() {
    const found = [];
    const seenKeys = new Set();

    const tryPush = (obj) => {
      if (!obj || typeof obj !== 'object') return;
      const rawContent = obj.content ?? obj.html_content ?? obj.question_content ?? obj.html;
      const rawJson = obj.json_content ?? obj.jsonQuestion ?? obj.json ?? obj.question_json;
      const hasDirectStructure = Array.isArray(obj.options) || Array.isArray(obj.answers) ||
                                 Array.isArray(obj.links) || Array.isArray(obj.pairs) ||
                                 Array.isArray(obj.mistakes) || Array.isArray(obj.items) ||
                                 Array.isArray(obj.groups) || Array.isArray(obj.columns) ||
                                 (Array.isArray(obj.children) && (obj.type || obj.q_type || obj.id || obj.id_quiz));

      if (rawContent == null && rawJson == null && !hasDirectStructure) return;

      const id = String(obj.id || obj.id_quiz || obj.id_script || obj.question_id || found.length + 1);
      const sigPart1 = typeof rawContent === 'string' ? rawContent.slice(0, 40) : '';
      const sigPart2 = typeof rawJson === 'string' ? rawJson.slice(0, 40) : safeStringify(rawJson || obj).slice(0, 40);
      const key = `${id}_${sigPart1}_${sigPart2}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);

      found.push({
        id,
        q_type: obj.q_type || obj.type || 0,
        content: typeof rawContent === 'string' ? rawContent : '',
        json_content: typeof rawJson === 'string'
          ? rawJson
          : (rawJson && typeof rawJson === 'object' ? safeStringify(rawJson) : (hasDirectStructure ? safeStringify(obj) : ''))
      });
    };

    const visited = new WeakSet();
    const walkObj = (node, depth) => {
      if (!node || typeof node !== 'object' || depth > 11) return;
      if (visited.has(node)) return;
      visited.add(node);

      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) walkObj(node[i], depth + 1);
        return;
      }
      tryPush(node);
      const keys = Object.keys(node);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (k === 'window' || k === 'document' || k === 'parent' || k === 'top' || k === 'self' || k === 'globalThis') continue;
        try {
          const val = node[k];
          if (val && typeof val === 'object') walkObj(val, depth + 1);
        } catch (e) {}
      }
    };

    queryAllDeep('*').forEach(el => {
      try {
        if (el.tagName && el.tagName.includes('-')) {
          ['jsonQuestion', 'questionData', 'question', 'data', 'item', 'quiz', 'config', 'state', 'questions', 'listQuestion', 'currentQuestion'].forEach(prop => {
            if (el[prop] && typeof el[prop] === 'object') walkObj(el[prop], 0);
          });
        }
      } catch (e) {}
    });

    const shellNames = ['__OLM_COURSEWARE_ASSIGN_V2_SHELL__', 'data_practice', 'data_exam', 'data_cate', 'data_quiz', 'EXAM_UI', 'CORE_OLM', 'data_lesson'];
    shellNames.forEach(name => {
      try { if (UW[name]) walkObj(UW[name], 0); } catch (e) {}
    });
    CAPTURED_JSON.forEach(p => walkObj(p, 0));

    // gộp các content bắt được từ PAGE_HOOK (file 1) — dùng để khớp đề bài khi API không trả đủ
    HOOKED_CONTENTS.forEach(h => {
      const key = `${h.id}_hook`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      found.push({ id: h.id, q_type: 0, content: h.content, json_content: '' });
    });

    return found;
  }

  function extractQuizIds() {
    const urlNums = new Set((location.pathname + ' ' + location.search).match(/\d{9,}/g) || []);
    const validId = x => {
      const n = parseInt(String(x), 10);
      return isFinite(n) && n > 1e6 && !urlNums.has(String(n));
    };

    const collected = new Set();
    let metaInfo = {};

    const objNames = ['data_practice', 'data_exam', 'data_cate', 'data_quiz', '__OLM_COURSEWARE_ASSIGN_V2_SHELL__', 'EXAM_UI', 'CORE_OLM', 'data_lesson'];
    for (const name of objNames) {
      const o = UW[name];
      if (!o || typeof o !== 'object') continue;
      if (o.id_subject || o.id_category || o.id_skill) metaInfo = o;
      for (const k of ['list_id_quiz', 'list_cate_quiz', 'list_all', 'list_quiz', 'id_quizs']) {
        if (!Array.isArray(o[k]) || !o[k].length) continue;
        o[k].forEach(v => {
          const id = (v && typeof v === 'object') ? (v.id_script || v.id_quiz || v.id) : v;
          if (validId(id)) collected.add(String(id));
        });
      }
    }

    queryAllDeep('*').forEach(el => {
      try {
        const jq = el.jsonQuestion;
        if (jq && typeof jq === 'object') {
          const cand = jq.id || jq.id_script || jq.question_id || jq.id_quiz || jq._id;
          if (validId(cand)) collected.add(String(cand));
          const rawStr = safeStringify(jq);
          (rawStr.match(/\b\d{9,14}\b/g) || []).forEach(n => { if (validId(n)) collected.add(n); });
        }
        ['data-id-quiz', 'data-quiz-id', 'id-quiz', 'data-id', 'data-question-id'].forEach(attr => {
          const val = el.getAttribute && el.getAttribute(attr);
          if (validId(val)) collected.add(String(val));
        });
      } catch (e) {}
    });

    for (const s of document.scripts) {
      const txt = s.textContent || '';
      const m = txt.match(/(?:list_id_quiz|id_quizs|quiz_ids)\s*[:=]\s*\[([^\]]+)\]/);
      if (m) {
        (m[1].match(/\d+/g) || []).forEach(n => { if (validId(n)) collected.add(n); });
      }
    }

    const dig = (node, d) => {
      if (!node || typeof node !== 'object' || d > 6) return;
      if (Array.isArray(node)) { node.forEach(x => validId(x) ? collected.add(String(x)) : dig(x, d + 1)); return; }
      for (const k of Object.keys(node)) {
        if (/skill/i.test(k)) continue;
        if (/^(id_script|id_quiz|id_question|quiz_id|id_qlib)$/i.test(k) && validId(node[k])) {
          collected.add(String(node[k]));
        } else if (typeof node[k] === 'object') {
          dig(node[k], d + 1);
        }
      }
    };
    CAPTURED_JSON.forEach(p => dig(p, 0));

    return { ids: [...collected], info: metaInfo };
  }

  async function loadQuestionBank(ids, info) {
    const localRaw = harvestLocalQuestionObjects();

    if (ids.length) {
      const token = getCsrf();
      const subject = String(info.id_subject || UW.data_exam?.id_subject || UW.__OLM_COURSEWARE_ASSIGN_V2_SHELL__?.id_subject || '3');
      const skill = String(info.id_category || info.id_skill || UW.data_exam?.id_category || UW.__OLM_COURSEWARE_ASSIGN_V2_SHELL__?.id_skill || '5099276443');
      const cv = String(info.cv_q || '1');

      // FIX: loại trùng ID trước khi POST để tránh lỗi payload
      const uniqIds = [...new Set(ids)];
      const params = uniqIds.map((id, i) => `qlib_list[${i}]=${encodeURIComponent(id)}`);
      params.push(`id_subject=${encodeURIComponent(subject)}`, `id_skill=${encodeURIComponent(skill)}`, `cv_q=${encodeURIComponent(cv)}`, 'encodeXORBase64=true');

      const urls = ['/course/question/get-question-of-ids', '/index.php/course/question/get-question-of-ids', '/exam/question/get-question-of-ids'];
      for (const url of urls) {
        try {
          const res = await fetch(url, {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
              'X-CSRF-TOKEN': token,
              'X-Requested-With': 'XMLHttpRequest'
            },
            body: params.join('&')
          });
          if (!res.ok) continue;
          const json = await res.json();
          // FIX: API có thể trả mảng thuần hoặc bọc trong các field khác nhau
          let arr = null;
          if (Array.isArray(json)) arr = json;
          else if (json && typeof json === 'object') {
            for (const k of ['list_question', 'data', 'questions', 'list', 'result', 'items']) {
              if (Array.isArray(json[k]) && json[k].length) { arr = json[k]; break; }
            }
          }
          if (arr && arr.length) {
            return buildAnswerBank([...arr, ...localRaw]);
          }
        } catch (e) {}
      }
    }

    if (localRaw.length) {
      return buildAnswerBank(localRaw);
    }
    return [];
  }

  function extractJsonNodeText(node) {
    if (!node) return '';
    if (typeof node === 'string') return node;
    if (node.type === 'image' && node.url) {
      return `[img:${String(node.url).replace(/^https?:\/\/[^/]+/i, '').split('?')[0].trim()}]`;
    }
    let str = node.text || node.title || node.label || node.content || '';
    if (typeof str !== 'string') str = '';
    if (Array.isArray(node.children)) {
      node.children.forEach(ch => {
        const t = extractJsonNodeText(ch);
        if (t) str += (str && !/\s$/.test(str) ? ' ' : '') + t;
      });
    }
    return clean(str);
  }

  function buildAnswerBank(rawList) {
    const bank = [];
    const seenBankKeys = new Set();

    rawList.forEach(q => {
      const qid = String(q.id || '');
      const qType = Number(q.q_type || 0);
      const htmlStr = smartDecodeContent(q.content || '');
      const container = document.createElement('div');
      try { container.innerHTML = htmlStr; } catch (e) { return; }

      let jsonObj = null;
      try {
        const rawJsonStr = smartDecodeContent(q.json_content || '');
        if (rawJsonStr) jsonObj = JSON.parse(rawJsonStr);
      } catch (e) {}

      const jFills = [], jDrags = [], jLists = [], jSelects = [], jLinks = [], jMistakes = [], jGroups = [], jRowSelects = [];
      (function walkJson(n) {
        if (!n || typeof n !== 'object') return;
        const nType = String(n.type || n.name || '').toLowerCase();

        if (/fill|blank|input/.test(nType) && !/select|dropdown|radio|checkbox/.test(nType)) {
          const val = n.content ?? n.answer ?? n.correctAnswer ?? n.value ?? n.accept;
          if (val != null && typeof val !== 'object' && String(val).trim() !== '') {
            jFills.push(String(val));
          }
        }

        if ((nType === 'drag-more-item' || nType === 'drag-item') && (n.correct === true || n.is_correct === true)) {
          const txt = extractJsonNodeText(n);
          if (txt) jDrags.push(txt);
        }

        if (/group|classify|category|column|bucket|sort-group/.test(nType)) {
          const colArr = Array.isArray(n.groups) ? n.groups : (Array.isArray(n.columns) ? n.columns : (Array.isArray(n.children) ? n.children : []));
          colArr.forEach(col => {
            if (!col || typeof col !== 'object') return;
            const title = clean(col.title || col.name || col.label || extractJsonNodeText(col));
            const rawItems = Array.isArray(col.items) ? col.items : (Array.isArray(col.children) ? col.children : []);
            const items = rawItems.map(it => typeof it === 'string' ? clean(it) : extractJsonNodeText(it)).filter(Boolean);
            if (title && items.length) {
              jGroups.push({ title, items });
            }
          });
        }

        const itemText = clean(n.text || n.label || n.content || n.name || '');
        const groupTarget = clean(n.group ?? n.category ?? n.column ?? n.targetGroup ?? n.groupName ?? n.columnName ?? '');
        if (itemText && groupTarget && typeof itemText === 'string' && typeof groupTarget === 'string') {
          let existing = jGroups.find(g => similarity(g.title, groupTarget) >= 0.85);
          if (!existing) {
            existing = { title: groupTarget, items: [] };
            jGroups.push(existing);
          }
          if (!existing.items.some(x => similarity(x, itemText) >= 0.95)) {
            existing.items.push(itemText);
          }
        }

        if (/link|pair|match|connect|join|matching/i.test(nType)) {
          const arr = Array.isArray(n.children) ? n.children : (Array.isArray(n.pairs) ? n.pairs : (Array.isArray(n.links) ? n.links : (Array.isArray(n.items) ? n.items : (Array.isArray(n.list) ? n.list : (Array.isArray(n.connections) ? n.connections : [])))));
          arr.forEach(pairNode => {
            if (!pairNode || typeof pairNode !== 'object') return;
            if (Array.isArray(pairNode.children) && pairNode.children.length >= 2) {
              const lTxt = extractJsonNodeText(pairNode.children[0]);
              const rTxt = extractJsonNodeText(pairNode.children[1]);
              if (lTxt && rTxt) jLinks.push({ left: lTxt, right: rTxt });
            } else {
              // FIX: UI mới dùng nhiều bộ tên trường khác nhau cho cặp nối
              const lRaw = pairNode.left ?? pairNode.item ?? pairNode.a ?? pairNode.first ?? pairNode.question ?? pairNode.text ?? pairNode.name ?? pairNode.key;
              const rRaw = pairNode.right ?? pairNode.match ?? pairNode.b ?? pairNode.second ?? pairNode.answer ?? pairNode.value ?? pairNode.pair;
              if (lRaw != null && rRaw != null) {
                const lTxt = extractJsonNodeText(lRaw);
                const rTxt = extractJsonNodeText(rRaw);
                if (lTxt && rTxt && lTxt !== rTxt) jLinks.push({ left: lTxt, right: rTxt });
              }
            }
          });
        }

        const wrongCand = n.wrong ?? n.wrongWord ?? n.wrong_word ?? n.mistake ?? n.mistakeWord ?? n.mistake_word ?? n.errorWord ?? n.error_word ?? n.error ?? n.incorrect ?? n.invalid;
        const rightCand = n.correct ?? n.correctWord ?? n.correct_word ?? n.correctText ?? n.correct_text ?? n.fix ?? n.correction ?? n.right ?? n.replacement ?? n.answer;
        if (wrongCand != null && typeof wrongCand !== 'object') {
          const wStr = clean(String(wrongCand));
          const rStr = (rightCand != null && typeof rightCand !== 'object') ? clean(String(rightCand)) : '';
          if (wStr && wStr !== rStr) {
            jMistakes.push({ wrong: wStr, right: rStr });
          }
        }

        // FIX: dạng danh sách từ mà 1 từ bị đánh dấu sai (wrong/is_wrong/incorrect = true)
        const wordArr = Array.isArray(n.words) ? n.words : (Array.isArray(n.tokens) ? n.tokens : (Array.isArray(n.list_word) ? n.list_word : null));
        if (wordArr) {
          wordArr.forEach(w => {
            if (!w || typeof w !== 'object') return;
            const txt = clean(w.text ?? w.word ?? w.content ?? extractJsonNodeText(w));
            const isWrong = w.wrong === true || w.is_wrong === true || w.isWrong === true || w.incorrect === true || w.isError === true;
            if (txt && isWrong) {
              const fixTxt = (w.fix ?? w.correct ?? w.correctWord ?? w.replacement ?? '');
              jMistakes.push({ wrong: txt, right: typeof fixTxt === 'string' ? clean(fixTxt) : '' });
            }
          });
        }

        if (/select|dropdown/.test(nType)) {
          const rawOpts = Array.isArray(n.options) ? n.options : (Array.isArray(n.children) ? n.children : []);
          const allTexts = rawOpts.map(o => typeof o === 'string' ? clean(o) : extractJsonNodeText(o)).filter(Boolean);
          let correctVal = '';

          if (n.answer != null && String(n.answer).trim() !== '') correctVal = clean(String(n.answer));
          else if (n.correctAnswer != null && String(n.correctAnswer).trim() !== '') correctVal = clean(String(n.correctAnswer));
          else if (n.correct != null && typeof n.correct !== 'boolean') {
            if (typeof n.correct === 'number' && allTexts[n.correct]) correctVal = allTexts[n.correct];
            else correctVal = clean(String(n.correct));
          } else {
            const cObj = rawOpts.find(o => o && typeof o === 'object' && (o.correct === true || o.is_correct === true || o.isCorrect === true));
            if (cObj) correctVal = extractJsonNodeText(cObj);
          }

          if (!correctVal && allTexts.length) {
            correctVal = allTexts[0];
          }
          if (correctVal || allTexts.length) {
            const sObj = { correct: correctVal, all: allTexts.length ? allTexts : [correctVal] };
            jSelects.push(sObj);
            const rowContext = clean(n.prompt ?? n.question ?? n.rowText ?? n.dataText ?? n.label ?? n.title ?? '');
            if (rowContext) {
              jRowSelects.push({ context: rowContext, correct: correctVal, all: sObj.all });
            }
          }
        }

        const listArr = Array.isArray(n.children) ? n.children : (Array.isArray(n.options) && !/select|dropdown|mistake/.test(nType) ? n.options : null);
        if (listArr && (nType === 'olm-list' || nType === 'true-false' || nType === 'sort-list' || nType === 'reorder-list' || nType === 'olm-sort' || nType === 'radio-group' || nType === 'word-order' || nType === 'sentence-build' || Array.isArray(n.options))) {
          const parsedItems = listArr.map((c, cIdx) => ({
            idx: cIdx,
            text: stripOptionPrefix(extractJsonNodeText(c)),
            correct: c.correct === true || c.is_correct === true || c.isCorrect === true ||
                     (Array.isArray(c.children) && c.children.some(x => x.correct === true || x.is_correct === true))
          })).filter(x => x.text);
          if (parsedItems.length) {
            jLists.push({ isTf: nType === 'true-false', isWordOrder: nType === 'word-order' || nType === 'sentence-build', items: parsedItems });
          }
        }

        Object.values(n).forEach(v => Array.isArray(v) ? v.forEach(walkJson) : walkJson(v));
      })(jsonObj);

      let blocks = [...container.querySelectorAll('.question-content, .itemx, .quiz-question, .q-item')];
      if (!blocks.length) blocks = [container];

      blocks.forEach((blk, idx) => {
        const parseMulti = sel => [...blk.querySelectorAll(sel)].map(el => {
          const arr = clean(el.textContent).split('||').map(s => s.trim()).filter(Boolean);
          return { correct: arr[0] || '', all: arr };
        });

        let fills = [...blk.querySelectorAll('[data-accept], input[value]')].map(i => i.getAttribute('data-accept') || i.getAttribute('value') || '').filter(Boolean);
        if (!fills.length && jFills.length) {
          fills = (jFills.length > 1 && idx < jFills.length) ? [jFills[idx]] : jFills;
        }
        const qlib = UW.__qlib[qid];
        if (!fills.length && qlib?.runAll?.[idx]) {
          const src = qlib.runAll[idx].correctx || qlib.runAll[idx].correct || [];
          fills = src.map(v => Array.isArray(v) ? String(v[0]) : String(v)).filter(Boolean);
        }

        const htmlLinks = [...blk.querySelectorAll('.link-list > li')].map(li => {
          const parts = clean(li.textContent).split('||').map(s => s.trim()).filter(Boolean);
          return { left: parts[0] || '', right: parts[parts.length - 1] || '' };
        });
        const links = htmlLinks.length ? htmlLinks : jLinks;

        const htmlGroups = [...blk.querySelectorAll('.group-list > li, .column-list > li, .col-list > li')].map(li => {
          const parts = clean(li.textContent).split('||').map(s => s.trim()).filter(Boolean);
          return { title: parts[0] || '', items: parts.slice(1) };
        });
        const groups = htmlGroups.length ? htmlGroups : jGroups;

        let tfPairs = [];
        const tfEl = blk.querySelector('.true-false, #true-false');
        const jTfList = jLists.filter(l => l.isTf)[idx] || jLists.find(l => l.isTf);

        if (jTfList && jTfList.items.length) {
          tfPairs = jTfList.items;
        } else if (tfEl) {
          tfPairs = [...tfEl.querySelectorAll('li')].map(li => ({
            text: stripOptionPrefix(li.textContent),
            correct: /correct/i.test(li.className)
          })).filter(x => x.text);
        }

        let options = [];
        let correctTexts = [];
        let correctIdxs = [];
        let sortOrder = [];
        let isWordOrder = jLists.some(l => l.isWordOrder);
        const ol = blk.querySelector('ol.quiz-list, ul.quiz-sort, .sort-list, ol, ul');
        const jMcqList = jLists.filter(l => !l.isTf)[idx] || jLists.find(l => !l.isTf);

        if (ol && !ol.closest('.link-list, .group-list, .true-false')) {
          const lis = [...ol.children];
          options = lis.map(li => getOptionSignature(li)).filter(Boolean);
          lis.forEach((li, liIdx) => {
            if (/correct/i.test(li.className)) {
              correctTexts.push(getOptionSignature(li));
              correctIdxs.push(liIdx);
            }
          });
          sortOrder = options.slice();
        }
        if (jMcqList && jMcqList.items.length) {
          if (!options.length) options = jMcqList.items.map(x => x.text).filter(Boolean);
          if (jMcqList.items.length >= 2) {
            sortOrder = jMcqList.items.map(x => x.text).filter(Boolean);
          }
          if (!correctTexts.length) {
            correctTexts = jMcqList.items.filter(x => x.correct).map(x => x.text).filter(Boolean);
          }
          if (!correctIdxs.length) {
            correctIdxs = jMcqList.items.filter(x => x.correct).map(x => x.idx);
          }
        }
        if (jMcqList?.isWordOrder) isWordOrder = true;

        const htmlSelects = parseMulti('.selecttext');
        const selects = htmlSelects.length ? htmlSelects : jSelects;

        const dragmores = parseMulti('.dragmore');
        const drags = parseMulti('.dragtext');
        const rawDragChips = [...blk.querySelectorAll('.items-drag-box .drag-select, .drag-select')]
          .map(el => clean(el.textContent))
          .filter(Boolean);

        const clone = blk.cloneNode(true);
        clone.querySelectorAll('ol, ul, .true-false, .exp, pre, .dragtext, .dragmore, .selecttext, .link-list, .group-list, .items-drag-box').forEach(x => x.remove());
        const stem = clean(clone.textContent);

        const hasAnyAnswer = fills.length || links.length || groups.length || drags.length || dragmores.length ||
                             selects.length || jMistakes.length || options.length || correctTexts.length || correctIdxs.length || tfPairs.length;
        if (!hasAnyAnswer) return;

        const uniqKey = `${qid}_${stem.slice(0, 40)}_${options.join('|')}_${fills.join('|')}_${links.map(l => l.left).join('|')}_${jMistakes.map(m => m.wrong).join('|')}_${groups.map(g => g.title).join('|')}`;
        if (seenBankKeys.has(uniqKey)) return;
        seenBankKeys.add(uniqKey);

        bank.push({
          qid,
          qType,
          stem,
          isWordOrder,
          fills,
          links,
          groups,
          rowSelects: jRowSelects,
          drags,
          dragmores,
          dragApi: jDrags.length ? jDrags : rawDragChips,
          selects,
          mistakes: jMistakes,
          options,
          correctTexts,
          correctIdxs,
          sortOrder,
          tfPairs
        });
      });
    });
    return bank;
  }

  /* ==========================================================================
     4. BỘ GIẢI CHUYÊN BIỆT CHO TỪNG DẠNG BÀI
     ========================================================================== */
  let solvedTracker = new Set();

  function getCorrectAnswerMarkerY(el) {
    try {
      const box = el.closest('.question-content, .itemx, .card-body, .quiz-content, .quiz-itm') || el.getRootNode()?.host;
      if (!box) return Infinity;
      const scope = (box instanceof ShadowRoot || box.nodeType === 11) ? box : (box.shadowRoot || box);
      const markers = [...scope.querySelectorAll('*')].filter(m => /^(correct\s*answer|đáp\s*án\s*đúng)\s*:?$/i.test(clean(m.textContent)));
      if (markers.length) {
        const y = markers[0].getBoundingClientRect().top;
        if (y > 0) return y;
      }
    } catch (e) {}
    return Infinity;
  }

  function isInsideSolutionArea(el) {
    if (!el) return false;
    try {
      const markerY = getCorrectAnswerMarkerY(el);
      if (markerY < Infinity && el.getBoundingClientRect().top > markerY - 5) return true;
    } catch (e) {}
    return false;
  }

  function findElementQid(el) {
    if (!el) return '';
    try {
      const direct = el.closest('[data-id-quiz]')?.getAttribute('data-id-quiz');
      if (direct) return String(direct);
      const box = el.closest('.question-hold, .question-content, .itemx, .card-body, .quiz-itm, .q-item');
      const inner = box?.querySelector('[data-id-quiz]')?.getAttribute('data-id-quiz');
      if (inner) return String(inner);
      const host = el.getRootNode()?.host;
      if (host?.jsonQuestion) {
        return String(host.jsonQuestion.id || host.jsonQuestion.id_script || '');
      }
    } catch (e) {}
    return '';
  }

  // Tìm hộp chứa 1 câu hỏi (hỗ trợ UI mới không có class quen thuộc)
  function getQuestionBoxFor(el) {
    const direct = el.closest('.question-hold, .question-content, .itemx, .card-body, .quiz-itm, .q-item, .question-container, [class*="question-card"], [class*="quiz-card"], [class*="question-box"]');
    if (direct) return direct;
    let cur = el, lastFit = null;
    for (let i = 0; i < 9 && cur; i++) {
      try { cur = cur.parentElement || (cur.getRootNode ? (cur.getRootNode().host || null) : null); } catch (e) { break; }
      if (!cur || cur === document.body || typeof cur.textContent !== 'string') break;
      const len = clean(cur.textContent).length;
      if (len >= 80 && len <= 4000) {
        lastFit = cur;
        if (len >= 120) break;
      }
    }
    return lastFit || (el.getRootNode ? el.getRootNode().host : null);
  }

  function getContextStem(el) {
    const box = getQuestionBoxFor(el);
    if (!box) return '';
    const skipSel = 'input, textarea, select, .qselect, .quiz-list, .dragtext, .dragmore, .boxlink, .drag-item, .exp, .true-false, tr.tf-row, .ui-sortable, .items-drag-box';

    if (box instanceof ShadowRoot || box.nodeType === 11) {
      return [...box.children]
        .filter(ch => !ch.matches || !ch.matches(skipSel))
        .map(katexText)
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
    }
    const targetNode = box.shadowRoot || box;
    if (targetNode instanceof ShadowRoot || targetNode.nodeType === 11) {
      return [...targetNode.children]
        .filter(ch => !ch.matches || !ch.matches(skipSel))
        .map(katexText)
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
    }
    if (typeof targetNode.cloneNode !== 'function') return katexText(targetNode);
    const clone = targetNode.cloneNode(true);
    // FIX: clone có thể không hỗ trợ querySelectorAll
    if (!clone || typeof clone.querySelectorAll !== 'function') return katexText(targetNode);
    clone.querySelectorAll(skipSel).forEach(x => x.remove());
    return katexText(clone);
  }

  // Lấy dòng/văn bản gần nhất chứa phần tử (dùng để khớp đáp án khi UI tách từng dòng)
  function getLocalContextLine(el) {
    let cur = el;
    for (let i = 0; i < 6 && cur; i++) {
      try { cur = cur.parentElement; } catch (e) { break; }
      if (!cur || cur === document.body) break;
      const t = clean(cur.textContent);
      if (t.length >= 30) return t.slice(0, 300);
    }
    return '';
  }

  async function clickCheckAnswerButtons(log) {
    let clicked = 0;
    const checkRegex = /^(kiểm\s*tra(\s*đáp\s*án)?|xác\s*nhận|check(\s*answer)?|nộp\s*câu(\s*này)?)$/i;

    const candidates = queryAllDeep('button, a, [role=button], input[type="button"], input[type="submit"], .btn').filter(el => {
      if (!isVisible(el) || solvedTracker.has(el) || el.closest(PANEL_SEL)) return false;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true' || /\bdisabled\b/i.test(el.className || '')) return false;

      const txt = clean(el.tagName === 'INPUT' ? el.value : el.textContent);
      if (!txt || txt.length > 35) return false;
      if (/nộp\s*bài|hoàn\s*thành|làm\s*lại|luyện\s*tập\s*lại|bỏ\s*qua|tiếp\s*tục|next|prev|trước/i.test(txt)) return false;

      return checkRegex.test(txt) ||
             /btn-check|check-answer|btn-submit-question/i.test(el.id || '') ||
             /btn-check|check-answer|submit-question/i.test(el.className || '');
    });

    for (const btn of candidates) {
      btn.style.outline = '2px solid #2563eb';
      triggerClick(btn);
      solvedTracker.add(btn);
      clicked++;
      await sleep(220);
    }

    if (clicked > 0 && log) {
      log(`🔎 Đã bấm kiểm tra đáp án (${clicked} nút).`);
    }
    return clicked;
  }

  // 4.0. Giải CÂU SẮP XẾP THỨ TỰ (Reorder / Sort danh sách)
  async function solveSortExercises(bank, log) {
    const candidateContainers = queryAllDeep('ul.ui-sortable, ol.ui-sortable, .quiz-sort, .sort-list, [class*="sortable"], ul, ol, div').filter(container => {
      if (!isVisible(container) || solvedTracker.has(container) || isInsideSolutionArea(container)) return false;
      if (container.closest(PANEL_SEL + ', .link-list, .group-list, .true-false, .items-drag-box')) return false;
      if (container.querySelector('.qselect, input, select, textarea, .boxlink, tr.tf-row')) return false;

      const children = [...container.children].filter(isVisible);
      if (children.length < 2 || children.length > 20) return false;
      if (children.some(ch => ch.children.length > 3)) return false;

      let prevTop = -Infinity;
      const widths = [];
      for (const ch of children) {
        const txt = stripOptionPrefix(katexText(ch));
        if (!txt || txt.length > 350) return false;
        const rect = ch.getBoundingClientRect();
        if (rect.height < 20 || rect.width < 150) return false;
        if (rect.top < prevTop - 5) return false;
        prevTop = rect.top;
        widths.push(rect.width);
      }
      const maxW = Math.max(...widths), minW = Math.min(...widths);
      return (maxW - minW) <= 15;
    });

    if (!candidateContainers.length) return 0;
    let solved = 0;

    for (const container of candidateContainers) {
      const domItems = [...container.children].filter(isVisible);
      const domTexts = domItems.map(el => getOptionSignature(el));

      let bestItem = null, bestScore = 0;
      bank.forEach(it => {
        const orderList = (it.sortOrder && it.sortOrder.length >= 2) ? it.sortOrder : it.options;
        if (!orderList || orderList.length !== domItems.length) return;

        const isSortPrompt = /sắp\s*xếp|thứ\s*tự|reorder|re-order|arrange|order\s+the/i.test(it.stem);
        if (it.correctTexts && it.correctTexts.length > 0 && it.correctTexts.length < orderList.length && !isSortPrompt) {
          return;
        }

        const hit = domTexts.reduce((sum, dt) => sum + Math.max(0, ...orderList.map(ot => similarity(dt, ot))), 0);
        const itemScore = hit / orderList.length;
        if (itemScore > bestScore) { bestScore = itemScore; bestItem = it; }
      });

      if (!bestItem || bestScore < 0.75) continue;
      const targetOrder = (bestItem.sortOrder && bestItem.sortOrder.length >= 2) ? bestItem.sortOrder : bestItem.options;

      for (let targetIdx = 0; targetIdx < targetOrder.length; targetIdx++) {
        const wantText = targetOrder[targetIdx];
        const currentChildren = [...container.children].filter(isVisible);

        let matchEl = null, maxSim = 0;
        for (let j = targetIdx; j < currentChildren.length; j++) {
          const sim = similarity(getOptionSignature(currentChildren[j]), wantText);
          if (sim > maxSim) { maxSim = sim; matchEl = currentChildren[j]; }
        }

        if (!matchEl || maxSim < 0.7) continue;
        const refNode = currentChildren[targetIdx];

        if (matchEl !== refNode) {
          await simulateNativeDrag(matchEl, refNode);
          const afterDrag = [...container.children].filter(isVisible);
          if (afterDrag[targetIdx] !== matchEl) {
            container.insertBefore(matchEl, refNode);
          }
        }
        matchEl.style.outline = '2px solid #16a34a';
        await sleep(40);
      }

      const finalChildren = [...container.children].filter(isVisible);
      const originalInds = finalChildren.map(el => {
        const v = el.getAttribute('data-ind') ?? el.getAttribute('ind') ?? el.getAttribute('data-id');
        return v != null ? Number(v) : null;
      });

      try {
        if (UW.jQuery) {
          const $c = UW.jQuery(container);
          const $first = UW.jQuery(finalChildren[0]);
          const inst = $c.data('ui-sortable') || $c.data('sortable');
          if (inst) {
            inst.refresh();
            inst._trigger('update', null, { item: $first });
            inst._trigger('stop', null, { item: $first });
          }
          $c.trigger('sortupdate', { item: $first });
          $c.trigger('sortstop', { item: $first });
          $c.trigger('change');
        }
      } catch (e) {}

      const hostComp = container.getRootNode()?.host;
      if (hostComp) {
        const orderedTexts = finalChildren.map(el => stripOptionPrefix(katexText(el)));
        if (originalInds.every(x => x != null && !isNaN(x))) {
          hostComp.userAnswer = originalInds;
        } else {
          hostComp.userAnswer = orderedTexts;
        }
        if (typeof hostComp.requestUpdate === 'function') hostComp.requestUpdate();
      }

      container.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      solvedTracker.add(container);
      solved++;
    }

    if (solved > 0) log(`🔢 Đã sắp xếp lại ${solved} danh sách.`);
    return solved;
  }

  // 4.0b. Giải SẮP XẾP TỪ THÀNH CÂU / CHỌN TỪ ĐIỀN CÂU THEO THỨ TỰ (dạng mới)
  function findWordChipRows() {
    const rows = [];
    const seen = new Set();
    queryAllDeep('div, ul, ol, p').forEach(c => {
      if (!isVisible(c) || seen.has(c) || c.closest(PANEL_SEL)) return;
      if (isInsideSolutionArea(c)) return;
      if (c.querySelector('.qselect, input, select, textarea')) return;
      const kids = [...c.children].filter(k => isVisible(k));
      if (kids.length < 3 || kids.length > 14) return;
      const tops = [];
      for (const k of kids) {
        const t = stripOptionPrefix(katexText(k));
        if (!t || t.length > 40) return;
        const r = k.getBoundingClientRect();
        if (r.width > 150 || r.width < 20 || r.height < 18 || r.height > 64) return;
        if (k.children.length > 2) return;
        tops.push(r.top);
      }
      if (Math.max(...tops) - Math.min(...tops) > 40) return; // phải nằm trên cùng 1 hàng ngang
      seen.add(c);
      rows.push(c);
    });
    return rows;
  }

  function findAnswerStrip(rowEl) {
    const box = rowEl.closest('.question-content, .itemx, .card-body, .quiz-itm, .question-hold') || rowEl.getRootNode()?.host || document;
    const scope = (box instanceof ShadowRoot || box.nodeType === 11) ? box : (box.shadowRoot || box);
    if (!scope || typeof scope.querySelectorAll !== 'function') return null;

    const rowTop = rowEl.getBoundingClientRect().top;
    const cands = [...scope.querySelectorAll('div, ul, ol, p')].filter(el => {
      if (el === rowEl || rowEl.contains(el) || el.contains(rowEl)) return false;
      if (!isVisible(el) || isInsideSolutionArea(el) || el.closest(PANEL_SEL)) return false;
      const cls = (typeof el.className === 'string') ? el.className.toLowerCase() : '';
      const t = clean(el.textContent);
      if (/answer|result|sentence|word-list|list-word|box-word|strip|target|drop-zone|dropzone/.test(cls)) return true;
      const r = el.getBoundingClientRect();
      return !t && r.height >= 30 && r.height <= 120 && r.width >= 200;
    });

    cands.sort((a, b) => Math.abs(a.getBoundingClientRect().top - rowTop) - Math.abs(b.getBoundingClientRect().top - rowTop));
    return cands[0] || null;
  }

  async function solveWordOrderExercises(bank, log) {
    const rows = findWordChipRows();
    if (!rows.length) return 0;
    let solved = 0;

    for (const row of rows) {
      if (solvedTracker.has(row)) continue;
      const chips = [...row.children].filter(k => isVisible(k) && !solvedTracker.has(k));
      if (chips.length < 3) continue;
      const chipSigs = chips.map(c => getOptionSignature(c));

      let bestItem = null, bestScore = 0;
      bank.forEach(it => {
        const order = (it.sortOrder && it.sortOrder.length >= 2) ? it.sortOrder : null;
        if (!order || order.length !== chips.length) return;
        let hit = 0;
        chipSigs.forEach(cs => { hit += Math.max(0, ...order.map(ot => similarity(cs, ot))); });
        const sc = hit / order.length;
        if (sc > bestScore) { bestScore = sc; bestItem = it; }
      });

      if (!bestItem || bestScore < 0.75) continue;
      const targetOrder = bestItem.sortOrder;
      const strip = findAnswerStrip(row);
      const rowBox = row.getBoundingClientRect();

      for (const want of targetOrder) {
        const chip = [...row.children].filter(isVisible).find(c =>
          !solvedTracker.has(c) && similarity(getOptionSignature(c), want) >= 0.7);
        if (!chip) continue;

        chip.style.outline = '2px solid #16a34a';
        const beforeTop = chip.getBoundingClientRect().top;
        triggerClick(chip);
        await sleep(160);

        const moved = !chip.isConnected || Math.abs(chip.getBoundingClientRect().top - beforeTop) > 6 ||
                      Math.abs(chip.getBoundingClientRect().top - rowBox.top) > 40;
        if (!moved && strip) {
          await simulateNativeDrag(chip, strip);
          await sleep(150);
        }
        solvedTracker.add(chip);
        solved++;
        await sleep(60);
      }

      solvedTracker.add(row);
    }

    if (solved > 0) log(`📝 Đã xếp ${solved} từ theo đúng thứ tự.`);
    return solved;
  }

  // 4.1. Giải NỐI CẶP (Nối cột)
  async function solveLinkExercises(bank, log) {
    let lefts = queryAllDeep('.boxlink.left, .link-left, [data-link-side="left"], .left-item, .col-left .item')
      .filter(el => isVisible(el) && !solvedTracker.has(el) && !isInsideSolutionArea(el));
    let rights = [];

    if (lefts.length) {
      const root = lefts[0].getRootNode() || document;
      rights = [...root.querySelectorAll('.boxlink.right, .link-right, [data-link-side="right"], .right-item, .col-right .item')]
        .filter(el => isVisible(el) && !isInsideSolutionArea(el));
    } else {
      const allLinkCards = queryAllDeep('div, li, button, p, span, a, label').filter(el => {
        if (!isVisible(el) || isInsideSolutionArea(el) || el.closest(PANEL_SEL)) return false;
        const txt = clean(el.textContent);
        if (!txt || txt.length > 220 || /^\d+$/.test(txt) || /^match\.?$/i.test(txt)) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 110 || r.width > 900 || r.height < 22 || r.height > 140) return false;
        const sameSizeKids = [...el.children].filter(k => {
          const kr = k.getBoundingClientRect();
          return kr.height >= 22 && kr.width >= 110;
        });
        return sameSizeKids.length <= 1;
      });
      // FIX: bỏ ứng viên bị lồng trong ứng viên khác (nút ngoài + span chữ bên trong)
      const deduped = allLinkCards.filter(c => !allLinkCards.some(o => o !== c && o.contains(c)));

      const byLeftX = new Map();
      deduped.forEach(el => {
        const xBucket = Math.round(el.getBoundingClientRect().left / 30);
        if (!byLeftX.has(xBucket)) byLeftX.set(xBucket, []);
        byLeftX.get(xBucket).push(el);
      });

      const cols = [...byLeftX.entries()]
        .filter(([, arr]) => arr.length >= 2)
        .sort((a, b) => a[0] - b[0]);

      if (cols.length >= 2) {
        const col1 = cols[0][1].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
        const col2 = cols[cols.length - 1][1].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
        const maxLeft1 = Math.max(...col1.map(e => e.getBoundingClientRect().left));
        const minLeft2 = Math.min(...col2.map(e => e.getBoundingClientRect().left));
        if (Math.abs(col1.length - col2.length) <= 2 && minLeft2 - maxLeft1 > 50) {
          lefts = col1;
          rights = col2;
        }
      }
    }

    if (!lefts.length || !rights.length) return 0;

    const root = lefts[0].getRootNode() || document;
    const getLineCount = () => root.querySelectorAll('.lines line, svg line, path.link-line, line, path').length;
    let solved = 0;

    for (const left of lefts) {
      if (solvedTracker.has(left)) continue;
      const lid = left.getAttribute('id') || left.getAttribute('data-id') || left.getAttribute('data-link') || left.getAttribute('ind');
      let targetRight = null;

      if (lid != null && lid !== '') {
        targetRight = rights.find(r => {
          const rid = r.getAttribute('id') || r.getAttribute('data-id') || r.getAttribute('data-link') || r.getAttribute('ind');
          return String(rid) === String(lid);
        });
      }

      if (!targetRight) {
        const lText = getOptionSignature(left);
        for (const item of bank) {
          const pair = (item.links || []).find(p => similarity(p.left, lText) >= 0.78);
          if (pair) {
            targetRight = rights.find(r => similarity(getOptionSignature(r), pair.right) >= 0.78);
            if (targetRight) break;
          }
        }
      }

      if (!targetRight) continue;

      const linesBefore = getLineCount();
      left.style.outline = '3px solid #16a34a';
      targetRight.style.outline = '3px solid #16a34a';

      triggerClick(left);
      await sleep(130);
      triggerClick(targetRight);
      await sleep(180);

      if (getLineCount() <= linesBefore) {
        await simulateNativeDrag(left, targetRight);
        await sleep(180);
      }

      solvedTracker.add(left);
      solved++;
    }

    if (solved > 0) {
      await sleep(250);
      log(`🔗 Đã nối ${solved} cặp.`);
    }
    return solved;
  }

  // 4.1b. Giải TÌM VÀ SỬA LỖI SAI / CHỌN CÂU (TỪ) SAI TRONG TỪNG CÂU
  async function solveMistakeExercises(bank, log) {
    const allMistakes = bank.flatMap(it => it.mistakes || []);
    if (!allMistakes.length) return 0;
    let solved = 0;

    for (const m of allMistakes) {
      let targetEl = null;
      const wantWord = normalize(m.wrong);

      // 1) UI mới: từng TỪ là 1 nút/span riêng → bấm đúng TỪ bị sai
      if (wantWord) {
        const wordCands = queryAllDeep('span, button, a, label, em, strong, b, i, mark, div, p, li, td').filter(el => {
          if (!isVisible(el) || solvedTracker.has(el) || isInsideSolutionArea(el) || el.closest(PANEL_SEL)) return false;
          const t = clean(el.textContent);
          if (!t || t.length > Math.max(m.wrong.length * 3 + 12, 30)) return false;
          if (el.children.length > 2) return false;
          const r = el.getBoundingClientRect();
          return r.width > 8 && r.height > 8;
        });
        targetEl = wordCands.find(el => normalize(clean(el.textContent)) === wantWord) ||
                   wordCands.find(el => similarity(clean(el.textContent), m.wrong) >= 0.85 &&
                     ![...el.children].some(ch => similarity(ch.textContent, m.wrong) >= 0.85));
      }

      // 2) fallback: bấm khối nhỏ nhất CHỨA từ bị sai (từ chưa được bọc riêng)
      if (!targetEl && wantWord) {
        const containers = queryAllDeep('span, p, div, li, td, label, em').filter(el => {
          if (!isVisible(el) || solvedTracker.has(el) || isInsideSolutionArea(el) || el.closest(PANEL_SEL)) return false;
          const t = clean(el.textContent);
          if (!t || t.length > 400) return false;
          return normalize(t).includes(wantWord);
        });
        containers.sort((a, b) => clean(a.textContent).length - clean(b.textContent).length);
        targetEl = containers[0] || null;
      }

      // 3) fallback cũ: node chứa cụm từ/câu sai (dạng chọn CÂU sai — câu dài)
      if (!targetEl) {
        const allNodes = queryAllDeep('*').filter(el => {
          if (!isVisible(el) || solvedTracker.has(el) || isInsideSolutionArea(el) || el.closest(PANEL_SEL)) return false;
          const t = clean(el.textContent);
          return t && t.length > 0 && t.length <= 60;
        });
        const isChildMatch = el => [...el.children].some(ch => similarity(ch.textContent, m.wrong) >= 0.88);
        let candidates = allNodes.filter(el => similarity(el.textContent, m.wrong) >= 0.88 && !isChildMatch(el));
        if (!candidates.length) {
          const wideNodes = queryAllDeep('div, p, li, span, td').filter(el => {
            if (!isVisible(el) || solvedTracker.has(el) || isInsideSolutionArea(el) || el.closest(PANEL_SEL)) return false;
            const t = clean(el.textContent);
            return t && t.length > 60 && t.length <= 300;
          });
          candidates = wideNodes.filter(el => similarity(el.textContent, m.wrong) >= 0.82 &&
            ![...el.children].some(ch => similarity(ch.textContent, m.wrong) >= 0.82));
        }
        targetEl = candidates[0];
      }

      if (!targetEl) continue;

      targetEl.style.outline = '2px solid #dc2626';
      triggerClick(targetEl);
      solvedTracker.add(targetEl);
      await sleep(200);

      // sau khi bấm: có thể mở dropdown/select, ô input gõ lại, hoặc danh sách chip lựa chọn
      let fixed = false;
      const activeSelects = queryAllDeep('select').filter(s => isVisible(s) && !solvedTracker.has(s) && !isInsideSolutionArea(s));
      for (const sel of activeSelects) {
        const opt = m.right ? [...sel.options].find(o => similarity(o.textContent, m.right) >= 0.82) : null;
        if (opt) {
          sel.style.outline = '3px solid #16a34a';
          sel.value = opt.value;
          sel.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
          sel.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
          solvedTracker.add(sel);
          solved++;
          fixed = true;
          break;
        }
      }

      if (!fixed && m.right) {
        const anchorTop = targetEl.getBoundingClientRect().top;
        const popupInput = queryAllDeep('input, textarea, [contenteditable="true"]').filter(el => {
          if (!isVisible(el) || solvedTracker.has(el) || isInsideSolutionArea(el) || el.closest(PANEL_SEL)) return false;
          const cur = (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') ? el.value : el.textContent;
          if (!isBlankEmpty(cur)) return false;
          return Math.abs(el.getBoundingClientRect().top - anchorTop) < 400;
        });
        if (popupInput.length) {
          fillInputValue(popupInput[0], m.right);
          solvedTracker.add(popupInput[0]);
          solved++;
          fixed = true;
        } else if (await clickAnswerChipNear(targetEl, m.right)) {
          solved++;
          fixed = true;
        }
      }

      if (!fixed) solved++; // đã chọn đúng từ/câu sai (không cần bước sửa lại)
      await sleep(120);
    }

    const openSelects = queryAllDeep('select').filter(s => isVisible(s) && !solvedTracker.has(s) && !isInsideSolutionArea(s));
    for (const sel of openSelects) {
      const parentTxt = clean(sel.parentElement?.textContent || '');
      for (const m of allMistakes) {
        if (!m.right) continue;
        const opt = [...sel.options].find(o => similarity(o.textContent, m.right) >= 0.82);
        if (opt && (!m.wrong || parentTxt.toLowerCase().includes(m.wrong.toLowerCase()) || openSelects.length === allMistakes.length)) {
          sel.style.outline = '3px solid #16a34a';
          sel.value = opt.value;
          sel.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
          sel.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
          solvedTracker.add(sel);
          solved++;
          break;
        }
      }
    }

    if (solved > 0) log(`✏️ Đã chọn/sửa ${solved} lỗi sai.`);
    return solved;
  }

  // 4.2. Giải KÉO THẢ / CLICK ĐIỀN VÀO Ô TRỐNG
  async function solveDragFillExercises(bank, log) {
    const isBlankFilled = b => b && !isBlankEmpty(b.textContent);

    const blanks = queryAllDeep('.dragtext[ind], .dragmore[ind], .drop-blank[ind], .fill-drag[ind]')
      .filter(b => isVisible(b) && !isBlankFilled(b) && !solvedTracker.has(b) && !isInsideSolutionArea(b));
    if (!blanks.length) return 0;

    blanks.sort((a, b) => (parseInt(a.getAttribute('ind'), 10) || 0) - (parseInt(b.getAttribute('ind'), 10) || 0));

    const root = blanks[0].getRootNode() || document;
    const getChoices = () => [...root.querySelectorAll('.items-drag-box .drag-select, .drag-select, .drag-item')]
      .filter(el => isVisible(el) && !el.closest('.dragtext, .dragmore, .drop-blank, .fill-drag') && !isInsideSolutionArea(el));

    const choiceTexts = getChoices().map(katexText);
    const stem = getContextStem(blanks[0]);

    let bestItem = null, bestScore = -1;
    bank.forEach(it => {
      const candidates = [
        ...(it.dragmores || []).map(x => x.correct),
        ...(it.drags || []).map(x => x.correct),
        ...(it.dragApi || []),
        ...(it.fills || [])
      ].filter(Boolean);

      if (!candidates.length) return;
      let hit = choiceTexts.reduce((sum, ct) => sum + Math.max(0, ...candidates.map(ao => similarity(ct, ao))), 0);
      let sc = (hit / Math.max(choiceTexts.length, 1)) + (stem ? 0.35 * similarity(stem, it.stem) : 0);
      if (sc > bestScore) { bestScore = sc; bestItem = it; }
    });

    if (!bestItem) return 0;

    let orderedAnswers = [];
    if (bestItem.dragmores?.length) orderedAnswers = bestItem.dragmores.map(x => x.correct);
    else if (bestItem.drags?.length) orderedAnswers = bestItem.drags.map(x => x.correct);
    else if (bestItem.dragApi?.length) orderedAnswers = bestItem.dragApi.slice();
    else if (bestItem.fills?.length) orderedAnswers = bestItem.fills.slice();

    let solved = 0;

    for (let i = 0; i < blanks.length; i++) {
      const blank = blanks[i];
      const ind = parseInt(blank.getAttribute('ind'), 10);
      const idx = isNaN(ind) ? i : ind;
      const want = orderedAnswers[idx] ?? orderedAnswers[i];
      if (!want) continue;

      const targetChip = getChoices().find(c => similarity(katexText(c), want) >= 0.85);
      if (!targetChip) continue;

      targetChip.style.outline = '3px solid #16a34a';
      blank.style.outline = '2px dashed #16a34a';

      triggerClick(blank);
      await sleep(90);
      triggerClick(targetChip);
      await sleep(120);

      if (!isBlankFilled(blank)) {
        triggerClick(targetChip);
        await sleep(90);
        triggerClick(blank);
        await sleep(120);
      }

      if (!isBlankFilled(blank)) {
        await simulateNativeDrag(targetChip, blank);
        await sleep(120);
      }

      if (isBlankFilled(blank)) {
        solvedTracker.add(blank);
        solved++;
      }
    }

    if (solved > 0) log(`🧩 Đã điền ${solved}/${blanks.length} thẻ vào chỗ trống.`);
    return solved;
  }

  // 4.3. Giải ĐIỀN TỪ GÕ CHỮ (input / contenteditable / bảng điền)
  async function solveTextFillExercises(bank, log) {
    let shadowCount = 0;

    queryAllDeep('*').filter(el => /^TYPE-/i.test(el.tagName || '')).forEach(comp => {
      if (!isVisible(comp) || comp.__fillDone) return;
      const root = comp.shadowRoot || comp;
      const sInputs = [...root.querySelectorAll('input, textarea, [contenteditable="true"], [contenteditable=""], span.blank, .fill-me')]
        .filter(el => {
          if (!isVisible(el) || isInsideSolutionArea(el)) return false;
          if (el.tagName === 'INPUT') {
            const tp = (el.getAttribute('type') || 'text').toLowerCase();
            if (/^(button|submit|reset|checkbox|radio|hidden|file)$/.test(tp)) return false;
          }
          const cur = ('value' in el) ? el.value : el.textContent;
          return isBlankEmpty(cur);
        });
      if (!sInputs.length) return;

      // FIX: chỉ nhận câu khớp theo id, hoặc khớp đề bài tương đối cao (tránh điền nhầm)
      const qid = String(comp.jsonQuestion?.id || comp.jsonQuestion?.id_script || '');
      const stemTxt = katexText(root);
      let item = null;
      if (qid) item = bank.find(b => String(b.qid) === String(qid) && b.fills.length);
      if (!item) {
        let bestScore = 0.4;
        bank.forEach(b => {
          if (!b.fills.length) return;
          const sc = stemTxt ? similarity(stemTxt, b.stem) : 0;
          if (sc > bestScore) { bestScore = sc; item = b; }
        });
      }
      if (!item) return;

      const ua = (comp.userAnswer && typeof comp.userAnswer === 'object') ? comp.userAnswer : {};
      sInputs.forEach((inp, idx) => {
        const ind = inp.getAttribute('ind');
        const ansIdx = (ind != null && !isNaN(Number(ind))) ? Number(ind) : idx;
        const val = item.fills[ansIdx] ?? item.fills[idx] ?? item.fills[0];
        if (val != null) {
          inp.style.outline = '3px solid #16a34a';
          fillInputValue(inp, val);
          ua[ind ?? String(idx)] = clean(val).split('||')[0].trim();
          shadowCount++;
        }
      });
      if (shadowCount > 0) {
        comp.userAnswer = ua;
        comp.__fillDone = true;
        if (typeof comp.requestUpdate === 'function') comp.requestUpdate();
      }
    });

    const clickablePlaceholders = queryAllDeep('.fill-me, .fill-blank, span.blank, div.blank, [data-fillme-placeholder]').filter(el => {
      if (!isVisible(el) || solvedTracker.has(el) || isInsideSolutionArea(el)) return false;
      if (el.closest(PANEL_SEL + ', .drag-item, .drag-select, .search, .comment, nav, header')) return false;
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable) return false;
      return clean(el.textContent) === '?';
    });
    for (const ph of clickablePlaceholders) {
      triggerClick(ph);
      await sleep(60);
    }

    const selector = 'input, textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"], .fill-me, .fill-blank, span.blank, div.blank';
    const rawInputs = queryAllDeep(selector).filter(inp => {
      if (!isVisible(inp) || solvedTracker.has(inp) || inp.disabled || inp.readOnly || isInsideSolutionArea(inp)) return false;
      if (inp.closest(PANEL_SEL + ', .drag-item, .drag-select, .search, .comment, nav, header, .dragtext, .dragmore')) return false;
      if (inp.querySelector && inp.querySelector('input, textarea, [contenteditable]')) return false;

      if (inp.tagName === 'INPUT') {
        const tp = (inp.getAttribute('type') || 'text').toLowerCase();
        if (/^(button|submit|reset|checkbox|radio|hidden|file|image|range|color)$/.test(tp)) return false;
      } else if (inp.tagName !== 'TEXTAREA' && !inp.isContentEditable && inp.getAttribute('contenteditable') == null) {
        const hasAttr = inp.hasAttribute('data-accept') || inp.hasAttribute('data-fillme-placeholder');
        if (!hasAttr && clean(inp.textContent) !== '?') return false;
      }

      const cur = ('value' in inp && inp.tagName !== 'SPAN' && inp.tagName !== 'DIV') ? inp.value : inp.textContent;
      if (!isBlankEmpty(cur)) return false;

      return !!(
        inp.hasAttribute('data-accept') ||
        inp.getAttribute('placeholder') === '?' ||
        clean(cur) === '?' ||
        inp.getRootNode()?.host ||
        inp.closest('.question-content, .itemx, .card-body, .question-hold, .quiz-itm, .quiz-content, .fill-me, .fill-blank')
      );
    });

    if (!rawInputs.length) {
      if (shadowCount > 0) log(`✍️ Đã điền ${shadowCount} ô.`);
      return shadowCount;
    }

    const groups = new Map();
    rawInputs.forEach(inp => {
      // FIX: UI mới — gom tất cả ô trống của CÙNG 1 câu hỏi vào 1 nhóm (điền đúng thứ tự đáp án)
      const container = getQuestionBoxFor(inp) ||
                        inp.closest('.fill-me, .fill-blank, p, li, td') ||
                        inp.parentElement;
      if (!groups.has(container)) groups.set(container, []);
      groups.get(container).push(inp);
    });

    let domCount = 0;
    const usedBankItems = new Set();

    for (const inputs of groups.values()) {
      const directAccepts = inputs.map(i => i.getAttribute('data-accept'));
      if (directAccepts.every(v => v != null && v.trim() !== '')) {
        for (let k = 0; k < inputs.length; k++) {
          const inp = inputs[k];
          inp.style.outline = '3px solid #16a34a';
          fillInputValue(inp, directAccepts[k]);
          solvedTracker.add(inp);
          domCount++;
        }
        continue;
      }

      const qid = findElementQid(inputs[0]);
      let best = null;
      if (qid) {
        const idxById = bank.findIndex((it, idx) => String(it.qid) === String(qid) && it.fills && it.fills.length && !usedBankItems.has(idx));
        if (idxById >= 0) best = { it: bank[idxById], idx: idxById };
      }

      if (!best) {
        const stem = getContextStem(inputs[0]);
        const lineCtx = getLocalContextLine(inputs[0]);
        let bestScore = stem ? 0.4 : 0.1; // FIX: có đề bài thì phải khớp tương đối, không điền mù
        bank.forEach((it, idx) => {
          if (!it.fills || !it.fills.length) return;
          let sc = stem ? similarity(stem, it.stem) : 0.1;
          if (it.fills.length === inputs.length) sc += 0.25;
          // FIX: UI mới tách từng dòng — khớp theo dòng chứa ô trống với đề bài trong ngân hàng
          if (lineCtx) {
            const nLine = normalize(lineCtx).slice(0, 60);
            if (nLine && nLine.length >= 12 && normalize(it.stem).includes(nLine)) sc += 0.55;
          }
          if (usedBankItems.has(idx)) sc -= 0.4;
          if (sc > bestScore) { bestScore = sc; best = { it, idx }; }
        });
      }

      if (!best) continue;
      usedBankItems.add(best.idx);

      let answers = best.it.fills.slice();
      if (answers.length === 1 && inputs.length > 1) {
        const parts = answers[0].split(/\s*[|;]\s*/).filter(Boolean);
        if (parts.length > 1) answers = parts;
      }

      for (let k = 0; k < inputs.length; k++) {
        const inp = inputs[k];
        const ans = answers[k] ?? answers[0];
        if (ans == null) continue;
        inp.style.outline = '3px solid #16a34a';

        if (inp.tagName === 'SELECT') {
          // FIX: dropdown trong câu điền — chọn option theo nội dung đáp án
          const optVal = setSelectValueByText(inp, ans);
          if (optVal) {
            const hostComp = inp.getRootNode()?.host;
            if (hostComp) {
              const ua = (hostComp.userAnswer && typeof hostComp.userAnswer === 'object') ? hostComp.userAnswer : {};
              const ind = inp.getAttribute('ind') ?? inp.getAttribute('data-ind') ?? String(k);
              ua[ind] = optVal;
              hostComp.userAnswer = ua;
              if (typeof hostComp.requestUpdate === 'function') hostComp.requestUpdate();
            }
          }
          solvedTracker.add(inp);
          domCount++;
          continue;
        }

        fillInputValue(inp, ans);
        await sleep(60);

        const curVal = ('value' in inp && inp.tagName !== 'SPAN' && inp.tagName !== 'DIV') ? inp.value : inp.textContent;
        if (isBlankEmpty(curVal) && inp.tagName !== 'INPUT' && inp.tagName !== 'TEXTAREA' && !inp.isContentEditable) {
          // FIX: ô dạng nút "?" — bấm mở popup/dropdown rồi chọn đáp án đúng trong danh sách
          triggerClick(inp);
          await sleep(150);
          const chipOk = await clickAnswerChipNear(inp, ans);
          if (!chipOk) {
            const inner = queryAllDeep('input, textarea').filter(el => isVisible(el) && !solvedTracker.has(el) && isBlankEmpty(el.value) &&
              (inp.contains(el) || Math.abs(el.getBoundingClientRect().top - inp.getBoundingClientRect().top) < 70));
            if (inner.length) {
              fillInputValue(inner[0], ans);
              solvedTracker.add(inner[0]);
            }
          }
        }
        solvedTracker.add(inp);
        domCount++;
      }
    }

    const total = shadowCount + domCount;
    if (total > 0) log(`✍️ Đã điền ${total} ô trống.`);
    return total;
  }

  // 4.4. Giải PHÂN NHÓM / XẾP VÀO CỘT
  async function solveGroupExercises(bank, log) {
    let zones = queryAllDeep('ul.item-in[data-group], [data-group], .dropzone[data-title], .group-box, .col-group')
      .filter(el => isVisible(el) && !isInsideSolutionArea(el) && !el.closest(PANEL_SEL));

    if (!zones.length) {
      const cols = queryAllDeep('div, ul, section').filter(el => {
        if (!isVisible(el) || isInsideSolutionArea(el) || el.closest(PANEL_SEL)) return false;
        const r = el.getBoundingClientRect();
        return r.width >= 180 && r.width <= 600 && r.height >= 100 && r.height <= 650;
      });
      const byTop = new Map();
      cols.forEach(c => {
        const tBucket = Math.round(c.getBoundingClientRect().top / 20);
        if (!byTop.has(tBucket)) byTop.set(tBucket, []);
        byTop.get(tBucket).push(c);
      });
      for (const [, rowCols] of byTop.entries()) {
        if (rowCols.length >= 2) {
          zones = rowCols.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
          break;
        }
      }
    }

    if (!zones.length) return 0;

    let chips = queryAllDeep('.drag-item, .draggable-item, [draggable="true"]')
      .filter(el => isVisible(el) && !solvedTracker.has(el) && !isInsideSolutionArea(el) && !el.closest(PANEL_SEL));

    if (!chips.length) {
      chips = queryAllDeep('div, li, span, p').filter(el => {
        if (!isVisible(el) || solvedTracker.has(el) || isInsideSolutionArea(el) || el.closest(PANEL_SEL)) return false;
        if (el.children.length > 2) return false;
        const txt = clean(el.textContent);
        if (!txt || txt.length < 4 || txt.length > 220) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 140 || r.width > 560 || r.height < 24 || r.height > 120) return false;
        const isColHeader = zones.some(z => z === el || (z.contains(el) && el.getBoundingClientRect().top - z.getBoundingClientRect().top < 45));
        return !isColHeader;
      });
    }

    if (!chips.length) return 0;

    const getZoneTitle = z => {
      const attr = z.getAttribute('data-group') || z.getAttribute('data-title');
      if (attr) return clean(attr);
      const firstLine = clean(z.firstElementChild?.textContent || '') || clean(z.textContent).split('\n')[0];
      return firstLine;
    };

    const titles = zones.map(getZoneTitle).filter(Boolean);
    let bestItem = null, bestScore = 0;
    bank.forEach(it => {
      if (!it.groups?.length) return;
      const hits = it.groups.filter(g => titles.some(t => similarity(t, g.title) >= 0.72)).length;
      if (hits > bestScore) { bestScore = hits; bestItem = it; }
    });

    if (!bestItem) return 0;
    let solved = 0;

    for (const grp of bestItem.groups) {
      const zone = zones.find(z => similarity(getZoneTitle(z), grp.title) >= 0.72);
      if (!zone) continue;

      for (const word of grp.items) {
        const chip = chips.find(c => !solvedTracker.has(c) && similarity(katexText(c), word) >= 0.78);
        if (!chip) continue;

        chip.style.outline = '3px solid #16a34a';
        zone.style.outline = '2px dashed #16a34a';

        triggerClick(chip);
        await sleep(90);
        triggerClick(zone);
        await sleep(110);

        if (!zone.contains(chip)) {
          await simulateNativeDrag(chip, zone);
          await sleep(120);
        }

        solvedTracker.add(chip);
        solved++;
      }
      await sleep(220);
    }

    if (solved > 0) log(`🗂️ Đã phân loại ${solved} mục vào cột.`);
    return solved;
  }

  // 4.5. Giải DROPDOWN, ĐÚNG/SAI & TRẮC NGHIỆM (radio + checkbox nhiều đáp án)
  async function solveOtherExercises(bank, log) {
    let solved = 0;

    const selects = queryAllDeep('select').filter(s =>
      isVisible(s) && s.options.length >= 2 && !s.closest(PANEL_SEL) && !solvedTracker.has(s) && !isInsideSolutionArea(s)
    );

    if (selects.length) {
      const allRowSelects = bank.flatMap(it => it.rowSelects || []);

      for (let sIdx = 0; sIdx < selects.length; sIdx++) {
        const sel = selects[sIdx];
        const opts = [...sel.options].map(o => clean(o.textContent)).filter(Boolean);
        const rowEl = sel.closest('tr, .row, .item, li, div') || sel.parentElement;
        const rowClone = rowEl ? rowEl.cloneNode(true) : null;
        if (rowClone) rowClone.querySelectorAll('select').forEach(x => x.remove());
        const rowText = rowClone ? clean(rowClone.textContent) : '';

        let want = null;

        if (rowText && allRowSelects.length) {
          let bestRowMatch = null, bestRowSim = 0;
          for (const rs of allRowSelects) {
            const sim = similarity(rowText, rs.context);
            if (sim > bestRowSim) { bestRowSim = sim; bestRowMatch = rs; }
          }
          if (bestRowMatch && bestRowSim >= 0.45) {
            want = bestRowMatch.correct;
          }
        }

        if (!want) {
          let maxOptSc = 0;
          bank.forEach(it => {
            (it.selects || []).forEach(sObj => {
              const hit = opts.reduce((a, o) => a + Math.max(0, ...sObj.all.map(x => similarity(o, x))), 0);
              const sc = hit / Math.max(opts.length, 1);
              if (sc > maxOptSc) { maxOptSc = sc; want = sObj.correct; }
            });
          });
        }

        if (want) {
          // FIX: chọn option theo nội dung (không phụ thuộc option value)
          const okVal = setSelectValueByText(sel, want);
          if (okVal) {
            sel.style.outline = '3px solid #16a34a';

            const hostComp = sel.getRootNode()?.host;
            if (hostComp) {
              const ua = (hostComp.userAnswer && typeof hostComp.userAnswer === 'object') ? hostComp.userAnswer : {};
              const ind = sel.getAttribute('ind') ?? sel.getAttribute('data-ind') ?? String(sIdx);
              ua[ind] = okVal;
              hostComp.userAnswer = ua;
              if (typeof hostComp.requestUpdate === 'function') hostComp.requestUpdate();
            }

            solvedTracker.add(sel);
            solved++;
            await sleep(70);
          }
        }
      }
    }

    const tfRows = queryAllDeep('tr.tf-row, .tf-row').filter(r => isVisible(r) && !solvedTracker.has(r) && !isInsideSolutionArea(r));
    if (tfRows.length) {
      const allTfPairs = bank.flatMap(it => it.tfPairs || []);

      for (const row of tfRows) {
        const rowClone = row.cloneNode(true);
        rowClone.querySelectorAll('[data-tf-value], .qselect, button').forEach(el => el.remove());
        const tds = [...rowClone.querySelectorAll('td')];
        const rawRowText = tds.length >= 2 ? katexText(tds[0]) : katexText(rowClone);
        const clauseText = stripOptionPrefix(rawRowText).replace(/\b[ĐS]\s*[ĐS]?\s*$/, '').trim();

        let bestPair = null, bestSim = 0;
        for (const pair of allTfPairs) {
          const sim = similarity(clauseText, pair.text);
          if (sim > bestSim) {
            bestSim = sim;
            bestPair = pair;
          }
        }

        if (!bestPair || bestSim < 0.65) continue;
        const wantTrue = !!bestPair.correct;

        const btnTrue = row.querySelector('[data-tf-value="1"]');
        const btnFalse = row.querySelector('[data-tf-value="0"]');

        if (btnTrue || btnFalse) {
          const target = wantTrue ? btnTrue : btnFalse;
          if (target) {
            target.style.outline = '3px solid #16a34a';
            triggerClick(target);
            solvedTracker.add(row);
            solved++;
          }
        } else {
          const choiceBtns = [...row.querySelectorAll('.qselect, button, span, td')].filter(el => {
            const t = clean(el.textContent);
            return t === 'Đ' || t === 'S' || /^đúng$/i.test(t) || /^sai$/i.test(t);
          });

          if (choiceBtns.length >= 2) {
            const target = choiceBtns.find(el => {
              const t = clean(el.textContent);
              return wantTrue ? (t === 'Đ' || /^đúng$/i.test(t)) : (t === 'S' || /^sai$/i.test(t));
            });
            if (target) {
              target.style.outline = '3px solid #16a34a';
              triggerClick(target);
              solvedTracker.add(row);
              solved++;
            }
          } else {
            const cell = row.querySelector('.qselect, td:last-child');
            if (cell) {
              cell.style.outline = '3px solid #16a34a';
              triggerClick(cell);
              if (!wantTrue) { await sleep(90); triggerClick(cell); }
              solvedTracker.add(row);
              solved++;
            }
          }
        }
        await sleep(80);
      }
    }

    const getChoiceRow = (qsel) => {
      let cur = qsel.parentElement;
      for (let depth = 0; depth < 4 && cur; depth++) {
        const qCount = cur.querySelectorAll ? cur.querySelectorAll('.qselect, input[type="radio"], input[type="checkbox"]').length : 0;
        if (qCount === 1) {
          const txt = getOptionSignature(cur);
          if (txt) return cur;
        }
        if (qCount > 1) break;
        cur = cur.parentElement;
      }
      return qsel.closest('li, label, tr, td, .quiz-item, .option-item') || qsel.parentElement || qsel;
    };

    let qselects = queryAllDeep('.qselect').filter(el =>
      isVisible(el) &&
      !el.closest('.drag-item, .tf-row, ' + PANEL_SEL) &&
      !isInsideSolutionArea(el)
    );

    if (!qselects.length) {
      qselects = queryAllDeep('input[type="radio"], input[type="checkbox"]').filter(el =>
        isVisible(el) &&
        !el.closest(PANEL_SEL + ', nav, header') &&
        !isInsideSolutionArea(el)
      );
    }

    const qGroups = new Map();
    qselects.forEach(el => {
      // FIX: UI mới không có class cũ — dùng getQuestionBoxFor để gom đúng các đáp án của cùng 1 câu
      const box = el.closest('.quiz-itm, .question-content, .itemx, .card-body, .quiz-list, .question-hold') ||
                  getQuestionBoxFor(el) ||
                  el.getRootNode()?.host ||
                  el.parentElement;
      if (!qGroups.has(box)) qGroups.set(box, []);
      qGroups.get(box).push(el);
    });

    for (const [, opts] of qGroups.entries()) {
      if (opts.every(o => solvedTracker.has(o)) || opts.some(o => o.checked || /selected|active|checked/i.test(o.className))) {
        continue;
      }

      const rowEls = opts.map(o => getChoiceRow(o));
      const domSigs = opts.map((o, idx) => {
        const sigRow = getOptionSignature(rowEls[idx]);
        if (sigRow) return sigRow;
        const sigSelf = getOptionSignature(o);
        if (sigSelf) return sigSelf;
        const parentRow = o.closest('tr, li, div, label') || rowEls[idx];
        return stripOptionPrefix(katexText(parentRow));
      });

      const qid = findElementQid(opts[0]);
      const stem = getContextStem(opts[0]);

      let bestMcq = null, bestSc = -1;
      bank.forEach(it => {
        if (!it.options?.length && !it.correctIdxs?.length && !it.correctTexts?.length) return;
        const hit = domSigs.reduce((a, dt) => a + Math.max(0, ...(it.options || []).map(ao => similarity(dt, ao))), 0);
        const optScore = it.options?.length ? (hit / Math.max(domSigs.length, it.options.length)) : 0;
        const stemScore = stem ? similarity(stem, it.stem) : 0;
        const qidBonus = (qid && it.qid && String(qid) === String(it.qid)) ? 0.5 : 0;
        const sc = (stem ? (0.65 * optScore + 0.35 * stemScore) : optScore) + qidBonus;
        if (sc > bestSc) { bestSc = sc; bestMcq = it; }
      });

      if (bestMcq) {
        const targetSigs = bestMcq.correctTexts || [];
        const targetIdxs = bestMcq.correctIdxs || [];
        const loopCount = Math.max(targetSigs.length, targetIdxs.length);
        const isMulti = opts.some(o => (o.type || '').toLowerCase() === 'checkbox');
        let picked = 0;

        for (let k = 0; k < loopCount; k++) {
          const cText = targetSigs[k];
          const cIdx = targetIdxs[k];
          let bestOptIdx = -1, maxSim = 0;

          if (cText) {
            domSigs.forEach((sig, oIdx) => {
              const sim = similarity(sig, cText);
              if (sim > maxSim) { maxSim = sim; bestOptIdx = oIdx; }
            });
          }

          if ((bestOptIdx < 0 || maxSim < 0.75) && cIdx != null) {
            bestOptIdx = opts.findIndex(o => Number(o.getAttribute('ind') ?? o.getAttribute('data-ind')) === Number(cIdx));
            if (bestOptIdx < 0 && Number(cIdx) >= 0 && Number(cIdx) < opts.length) {
              bestOptIdx = Number(cIdx);
            }
          }

          if (bestOptIdx >= 0) {
            // FIX: checkbox nhiều đáp án — nếu đã tick nhầm option khác thì bỏ tick
            if (isMulti && opts[bestOptIdx].checked) {
              picked++;
              continue;
            }
            const targetQsel = opts[bestOptIdx];
            const targetRow = rowEls[bestOptIdx];
            targetQsel.style.outline = '3px solid #16a34a';
            if (targetRow && targetRow !== targetQsel) targetRow.style.outline = '2px solid #16a34a';

            triggerClick(targetQsel);
            await sleep(80);
            if (!targetQsel.checked && !/selected|active|checked/i.test(targetQsel.className) && targetRow && targetRow !== targetQsel) {
              const clickableInRow = targetRow.querySelector('input[type="radio"], input[type="checkbox"], label, .radio, .checkbox') || targetRow;
              triggerClick(clickableInRow);
            }
            picked++;
            await sleep(90);
          }
        }
        if (picked > 0 || loopCount > 0) {
          opts.forEach(o => solvedTracker.add(o));
          solved += Math.max(picked, 1);
        }
      }
    }

    if (solved > 0) log(`☑️ Đã chọn ${solved} đáp án.`);
    return solved;
  }

  /* ==========================================================================
     4.9. GIẢI TẤT CẢ BÀI HIỂN THỊ TRÊN MÀN HÌNH
     ========================================================================== */
  async function solveAllVisibleQuestions(bank, log) {
    let total = 0;
    total += await solveSortExercises(bank, log);
    total += await solveWordOrderExercises(bank, log);
    total += await solveLinkExercises(bank, log);
    total += await solveMistakeExercises(bank, log);
    total += await solveGroupExercises(bank, log);
    total += await solveDragFillExercises(bank, log);
    total += await solveTextFillExercises(bank, log);
    total += await solveOtherExercises(bank, log);

    if (total > 0) {
      await sleep(220);
      await clickCheckAnswerButtons(log);
      await sleep(250);
    }

    await clickResumeButton(log);
    return total;
  }

  // Bấm nút "Tiếp tục / Làm tiếp" (sau khi giải xong câu hỏi trong video) — KHÔNG tua video
  async function clickResumeButton(log, force) {
    const resumeBtn = queryAllDeep('button, a, [role=button], .btn').find(el => {
      if (!isVisible(el) || el.closest(PANEL_SEL)) return false;
      const t = clean(el.textContent);
      if (!t || t.length > 30 || /học\s*lại|làm\s*lại|replay|restart|nộp\s*bài/i.test(t)) return false;
      return /^(tiếp\s*tục|phát\s*tiếp|làm\s*tiếp|continue|resume|ok)$/i.test(t);
    });
    if (resumeBtn && (force || !hasActiveQuestionOnScreen())) {
      triggerClick(resumeBtn);
      await sleep(250);
      if (log) log('▶️ Đã bấm tiếp tục để sang phần kế tiếp.');
      return true;
    }
    return false;
  }

  /* ==========================================================================
     5. XEM VIDEO TỰ NHIÊN (KHÔNG TUA, GIỮ 1X ĐỂ TÍNH ĐỦ TỈ LỆ XEM + TỰ GIẢI CÂU HỎI)
     ========================================================================== */
  function isVideoLessonPage() {
    if (/\/video\b|video-bai|hoc-video/i.test(location.pathname + location.search)) return true;
    const hasYt = queryAllDeep('iframe').some(f => /youtube\.com|youtu\.be/i.test(f.src || ''));
    const hasHtml5 = queryAllDeep('video, .video-js, .plyr, .jwplayer').some(isVisible);
    const hasSideBtn = queryAllDeep('button, a, div, span').some(el =>
      isVisible(el) && /^(học\s*lại\s*video|tóm\s*tắt\s*bài\s*học)$/i.test(clean(el.textContent))
    );
    return (hasYt || hasHtml5) && (hasSideBtn || !document.getElementById('btn-next'));
  }

  function findAllYtPlayers() {
    const players = new Set(UW.__OLM_YT_PLAYERS__ || []);
    try {
      Object.keys(UW).forEach(k => {
        const v = UW[k];
        if (v && typeof v === 'object' && typeof v.playVideo === 'function' && typeof v.getPlayerState === 'function') {
          players.add(v);
        }
      });
    } catch (e) {}
    return [...players];
  }

  function postYtCommand(iframe, func, args = []) {
    try {
      iframe.contentWindow.postMessage(JSON.stringify({
        event: 'command',
        func: func,
        args: args
      }), '*');
    } catch (e) {}
  }

  function hasActiveQuestionOnScreen() {
    const widgets = queryAllDeep('.qselect, input[type="radio"], input[type="checkbox"], tr.tf-row, .tf-row, .dragtext[ind], .dragmore[ind], .boxlink.left, .drag-item, input[data-accept], .fill-me, .fill-blank, [data-fillme-placeholder], select');
    if (widgets.some(el => isVisible(el) && !el.closest(PANEL_SEL + ', nav, header') && !isInsideSolutionArea(el))) {
      return true;
    }
    const typeComps = queryAllDeep('*').filter(el => /^TYPE-/i.test(el.tagName || '') && isVisible(el));
    for (const comp of typeComps) {
      const root = comp.shadowRoot || comp;
      if (root.querySelector && root.querySelector('.qselect, input[type="radio"], input[type="checkbox"], input, select, textarea, .dragtext, .dragmore, tr.tf-row')) return true;
    }
    return false;
  }

  function isVideoFinished() {
    const ytPlayers = findAllYtPlayers();
    for (const p of ytPlayers) {
      try {
        if (typeof p.getPlayerState === 'function' && p.getPlayerState() === 0) return true;
      } catch (e) {}
    }
    const html5Videos = queryAllDeep('video');
    for (const v of html5Videos) {
      if (v.ended) return true;
      if (isFinite(v.duration) && v.duration > 0 && v.currentTime >= v.duration - 0.5 && v.paused) return true;
    }
    return false;
  }

  function ensureNaturalPlayback(isFirstTick) {
    const ytIframes = queryAllDeep('iframe').filter(f => /youtube\.com|youtu\.be/i.test(f.src || ''));
    const html5Videos = queryAllDeep('video');
    const ytPlayers = findAllYtPlayers();

    let isAnyPlaying = false;
    ytPlayers.forEach(p => {
      try {
        const state = typeof p.getPlayerState === 'function' ? p.getPlayerState() : -1;
        if (state === 1 || state === 3) isAnyPlaying = true;
        else if (state !== 0 && typeof p.playVideo === 'function') p.playVideo();
      } catch (e) {}
    });

    if (isFirstTick && !ytPlayers.length && ytIframes.length) {
      postYtCommand(ytIframes[0], 'playVideo');
      const wrap = ytIframes[0].parentElement;
      if (wrap) triggerClick(wrap);
    } else if (!isAnyPlaying && ytIframes.length) {
      ytIframes.forEach(f => postYtCommand(f, 'playVideo'));
    }

    html5Videos.forEach(v => {
      try {
        if (v.playbackRate !== 1) v.playbackRate = 1;
        if (v.paused && !v.ended) {
          v.play().catch(() => {
            v.muted = true;
            v.play().catch(() => {});
          });
        }
      } catch (e) {}
    });
  }

  /* ==========================================================================
     5b. BỘ NHỚ TIẾN ĐỘ (nhớ câu đã làm — dừng rồi bấm làm tiếp sẽ chạy tiếp câu kế,
         KHÔNG làm lại từ câu 1; video vẫn phát tự nhiên, KHÔNG TUA)
     ========================================================================== */
  function pageProgressKey(suffix) {
    const stablePath = location.pathname.replace(/\/(cau|question|q)[-=_]?\d+\/?$/i, '');
    return 'olm_auto_solver_progress_' + location.host + stablePath + (suffix ? '_' + suffix : '');
  }

  function loadDoneMemory(key) {
    try {
      let raw = '';
      try { if (typeof GM_getValue === 'function') raw = GM_getValue(key, '') || ''; } catch (e) {}
      if (!raw) { try { raw = localStorage.getItem(key) || ''; } catch (e) {} }
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.a)) return null;
      if (Date.now() - (parsed.t || 0) > 6 * 3600 * 1000) return null;
      return parsed.a;
    } catch (e) { return null; }
  }

  function saveDoneMemory(key, arr) {
    const payload = JSON.stringify({ t: Date.now(), a: arr.slice(-400) });
    try { if (typeof GM_setValue === 'function') GM_setValue(key, payload); } catch (e) {}
    try { localStorage.setItem(key, payload); } catch (e) {}
  }

  // Bộ nhớ thô (không hết hạn) — dùng cho cờ "làm lại từ đầu" sau khi xóa lịch sử
  function loadRawMemory(key) {
    try {
      let raw = '';
      try { if (typeof GM_getValue === 'function') raw = GM_getValue(key, '') || ''; } catch (e) {}
      if (!raw) { try { raw = localStorage.getItem(key) || ''; } catch (e) {} }
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return (parsed && Array.isArray(parsed.a)) ? parsed.a : null;
    } catch (e) { return null; }
  }

  function saveRawMemory(key, arr) {
    const payload = JSON.stringify({ t: Date.now(), a: arr.slice(-400) });
    try { if (typeof GM_setValue === 'function') GM_setValue(key, payload); } catch (e) {}
    try { localStorage.setItem(key, payload); } catch (e) {}
  }

  function clearRawMemory(key) {
    try { if (typeof GM_deleteValue === 'function') GM_deleteValue(key); } catch (e) {}
    try { localStorage.removeItem(key); } catch (e) {}
  }

  // Xóa TOÀN BỘ tiến độ đã lưu (mọi key olm_auto_solver_progress_*)
  function clearAllProgressMemory() {
    let removed = 0;
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.indexOf('olm_auto_solver_progress_') === 0) { localStorage.removeItem(k); removed++; }
      }
    } catch (e) {}
    try {
      if (typeof GM_listValues === 'function' && typeof GM_deleteValue === 'function') {
        GM_listValues().forEach(k => {
          if (String(k).indexOf('olm_auto_solver_progress_') === 0) { try { GM_deleteValue(k); removed++; } catch (e) {} }
        });
      }
    } catch (e) {}
    return removed;
  }

  async function watchVideoNaturalLoop(bank, log, btnEl, forceRedo) {
    log('🎬 Bắt đầu xem video tự nhiên (1x, KHÔNG tua để giữ tỉ lệ xem)...');
    log('👀 Tool sẽ tự động giải ngay khi video chạy tới chỗ có câu hỏi.');

    const fpsKey = pageProgressKey('fps');
    const doneFps = new Set(forceRedo ? [] : (loadDoneMemory(fpsKey) || []));
    if (doneFps.size) log(`📌 Nhớ ${doneFps.size} câu đã giải ở lần trước — sẽ KHÔNG làm lại, chỉ phát tiếp tới câu kế.`);

    let tick = 0;
    let lastSolvedFp = '';
    let solvedQuestionsCount = 0;
    let failFp = '';
    let failCount = 0;

    while (window.__OLM_IS_AUTO_RUNNING__) {
      if (btnEl) {
        btnEl.textContent = 'Đang canh video (Bấm để dừng)';
      }

      const freshLocal = buildAnswerBank(harvestLocalQuestionObjects());
      freshLocal.forEach(item => {
        if (!bank.some(b => b.stem === item.stem && b.qid === item.qid)) bank.push(item);
      });

      if (hasActiveQuestionOnScreen()) {
        const curFp = getPageFingerprint();
        if (curFp && (curFp === lastSolvedFp || doneFps.has(curFp))) {
          // Câu này đã giải rồi (ở phiên này hoặc lần chạy trước) → KHÔNG làm lại,
          // chỉ bấm "Tiếp tục/Làm tiếp" để sang câu kế. Video giữ nguyên vị trí phát, KHÔNG TUA.
          await solveAllVisibleQuestions(bank, () => {});
          await clickResumeButton(log, true);
          ensureNaturalPlayback(tick === 0);
        } else {
          await sleep(250);
          solvedTracker = new Set();
          queryAllDeep('*').forEach(el => { if (el.__fillDone) delete el.__fillDone; });

          const solvedNow = await solveAllVisibleQuestions(bank, log);
          if (solvedNow > 0) {
            solvedQuestionsCount++;
            try {
              doneFps.add(curFp);
              const fpAfter = getPageFingerprint();
              if (fpAfter) doneFps.add(fpAfter);
              saveDoneMemory(fpsKey, [...doneFps]);
            } catch (e) {}
            lastSolvedFp = getPageFingerprint() || curFp;
            failFp = '';
            log(`✅ Đã giải câu hỏi #${solvedQuestionsCount} trong video, tiếp tục phát...`);
            await clickResumeButton(log, true);
          } else {
            // chưa giải được (thiếu dữ liệu đáp án): thử lại tối đa 3 lần rồi bấm tiếp tục sang câu kế
            if (failFp !== curFp) { failFp = curFp; failCount = 1; } else failCount++;
            if (failCount >= 3) {
              log('⏭ Chưa bắt được đáp án cho câu này — bấm tiếp tục sang câu kế (không tua video).');
              lastSolvedFp = curFp;
              failCount = 0;
              await clickResumeButton(log, true);
            }
          }
        }
      } else {
        lastSolvedFp = '';
        failFp = '';
        if (isVideoFinished()) {
          log(`🎉 Video đã xem xong 100% (đã giải ${solvedQuestionsCount} lượt câu hỏi)!`);
          // bấm nút chuyển tiếp nếu có (KHÔNG tự nộp bài)
          const nextAfterVideo = findSafeNextButton();
          if (nextAfterVideo) {
            log('➡️ Chuyển phần tiếp theo...');
            triggerClick(nextAfterVideo);
            await sleep(1200);
            lastSolvedFp = '';
            continue;
          }
          break;
        }
        ensureNaturalPlayback(tick === 0);
      }

      tick++;
      await sleep(650);
    }
  }

  /* ==========================================================================
     6. ĐIỀU HƯỚNG CÂU HỎI
     ========================================================================== */
  function getPageFingerprint() {
    return queryAllDeep('.question-content, .itemx, .quiz-content, .qselect, input[type="radio"], select, input[data-accept], tr.tf-row, .ui-sortable, .dragmore, .dragtext')
      .filter(el => isVisible(el) && !isInsideSolutionArea(el))
      .map(e => getOptionSignature(e).slice(0, 40))
      .join('|');
  }

  function pillNumber(el) {
    const m = clean(el.textContent).match(/\d{1,3}/);
    return m ? Number(m[0]) : 0;
  }

  // Pill câu đã làm (có dấu ✓/✗ hoặc class đánh dấu đúng/sai)
  function pillHasDoneMark(el) {
    try {
      const t = clean(el.textContent);
      if (/[✓✔]/.test(t)) return true;
      if (/[✗✘×]/.test(t)) return true;
      const cls = typeof el.className === 'string' ? el.className : '';
      if (/(correct|wrong|done|answered|success|danger|error)/i.test(cls)) return true;
      if (el.querySelectorAll) {
        const icons = [...el.querySelectorAll('svg, i, img')];
        if (icons.some(ic => /(check|done|correct|success|close|wrong|times|cross|error)/i.test((ic.getAttribute('class') || '') + ' ' + (ic.getAttribute('src') || '')))) return true;
      }
    } catch (e) {}
    return false;
  }

  // Pill câu chưa mở khóa (mờ/ẩn — bấm không ăn)
  function pillIsLocked(el) {
    try {
      if (el.disabled || (el.getAttribute && el.getAttribute('aria-disabled') === 'true')) return true;
      const cls = typeof el.className === 'string' ? el.className : '';
      if (/disabled|locked/i.test(cls)) return true;
      const st = getComputedStyle(el);
      if (st && parseFloat(st.opacity) < 0.5) return true;
    } catch (e) {}
    return false;
  }

  function findNumberedQuestionPills() {
    const numBtns = queryAllDeep('button, a, span, div, li, [role=button]').filter(el => {
      if (!isVisible(el) || el.closest(PANEL_SEL)) return false;
      if (el.children.length > 3) return false;
      const t = clean(el.textContent);
      // cho phép pill có kèm dấu ✓/✗ (câu đã làm ở UI mới)
      if (!/^(\d{1,3})\s*[✓✔✗✘×]?$/.test(t) && !/^[✓✔✗✘×]\s*(\d{1,3})$/.test(t)) return false;
      const n = pillNumber(el);
      if (n < 1 || n > 150) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 20 && r.width <= 75 && r.height >= 20 && r.height <= 60;
    });

    const rowGroups = new Map();
    numBtns.forEach(el => {
      const topBucket = Math.round(el.getBoundingClientRect().top / 12);
      if (!rowGroups.has(topBucket)) rowGroups.set(topBucket, []);
      rowGroups.get(topBucket).push(el);
    });

    for (const group of rowGroups.values()) {
      const sorted = [...group].sort((a, b) => pillNumber(a) - pillNumber(b));
      const uniq = [];
      const seenNums = new Set();
      sorted.forEach(el => {
        const n = pillNumber(el);
        if (!seenNums.has(n)) { seenNums.add(n); uniq.push(el); }
      });
      if (uniq.length >= 2 && pillNumber(uniq[0]) === 1 && pillNumber(uniq[1]) === 2) {
        return uniq;
      }
    }
    return [];
  }

  function findSafeNextButton() {
    const submitRegex = /nộp\s*bài|hoàn\s*thành|kết\s*thúc|submit|finish/i;
    const nextRegex = /^(câu\s*(sau|tiếp)|tiếp(\s*theo)?|next|trang\s*sau|→|›|»)$/i;

    const btnNext = document.getElementById('btn-next');
    if (btnNext && isVisible(btnNext) && !btnNext.disabled && !submitRegex.test(clean(btnNext.textContent))) {
      return btnNext;
    }

    const btnDone = document.getElementById('btn-done');
    if (btnDone && isVisible(btnDone) && !btnDone.disabled) {
      const txt = clean(btnDone.textContent);
      if (/kiểm\s*tra|tiếp\s*tục|check|continue/i.test(txt) && !submitRegex.test(txt)) {
        return btnDone;
      }
    }

    const candidates = queryAllDeep('button, a, [role=button], span, div').filter(el => {
      if (!isVisible(el) || el.closest(PANEL_SEL)) return false;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true' || /disabled/i.test(el.className || '')) return false;
      const t = clean(el.textContent);
      if (!t || t.length > 25 || submitRegex.test(t) || /trước|prev/i.test(t)) return false;
      return nextRegex.test(t) || /next|btn-next|page-next/i.test(el.className || '');
    });

    return candidates[0] || null;
  }

  /* ==========================================================================
     7. GIAO DIỆN ĐIỀU KHIỂN
     ========================================================================== */
  function createUI() {
    if (document.getElementById('olm-auto-solver-panel') || document.getElementById('oas-bubble')) return;

    const panel = document.createElement('div');
    panel.id = 'olm-auto-solver-panel';
    panel.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483647;width:320px;background:#fff;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.28);font-family:Segoe UI,Roboto,sans-serif;overflow:hidden;user-select:none;';
    panel.innerHTML = `
      <div id="oas-head" style="background:linear-gradient(135deg,#1d4ed8,#15803d);color:#fff;padding:10px 14px;font-weight:600;font-size:13px;cursor:move;display:flex;justify-content:space-between;align-items:center;">
        <span>OLM AUTO SOLVER <small style="opacity:.75;font-weight:400">v${SCRIPT_VERSION}</small></span>
        <span id="oas-close" style="cursor:pointer;font-size:17px;line-height:1;">&times;</span>
      </div>
      <div style="padding:12px;display:grid;gap:8px;">
        <button id="oas-run" style="width:100%;padding:10px;border:none;border-radius:10px;background:#16a34a;color:#fff;font-size:14px;font-weight:600;cursor:pointer;box-shadow:0 3px 10px rgba(22,163,74,.3);">🚀 Auto làm bài toàn bộ</button>
        <button id="oas-clear" style="width:100%;padding:7px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;color:#64748b;font-size:12px;font-weight:600;cursor:pointer;">🗑 Xóa lịch sử làm bài</button>
        <div id="oas-log" style="font-size:11.5px;color:#334155;max-height:175px;overflow-y:auto;line-height:1.5;">Sẵn sàng. Bấm "Auto làm bài toàn bộ" để chạy từ đầu đến cuối — tool nhớ tiến độ, dừng rồi bấm lại sẽ làm tiếp câu kế (không làm lại từ câu 1).</div>
      </div>
    `;
    (document.body || document.documentElement).appendChild(panel);

    const logBox = document.getElementById('oas-log');
    const log = msg => {
      const d = document.createElement('div');
      d.textContent = msg;
      logBox.appendChild(d);
      while (logBox.children.length > 200) logBox.removeChild(logBox.firstChild);
      logBox.scrollTop = logBox.scrollHeight;
    };

    const head = document.getElementById('oas-head');
    let dragging = false, ox = 0, oy = 0;
    head.addEventListener('mousedown', e => {
      if (e.target.id === 'oas-close') return;
      dragging = true;
      const r = panel.getBoundingClientRect();
      ox = e.clientX - r.left; oy = e.clientY - r.top;
      panel.style.right = 'auto'; panel.style.bottom = 'auto';
      panel.style.left = r.left + 'px'; panel.style.top = r.top + 'px';
    });
    window.addEventListener('mousemove', e => {
      if (!dragging) return;
      panel.style.left = (e.clientX - ox) + 'px';
      panel.style.top = (e.clientY - oy) + 'px';
    });
    window.addEventListener('mouseup', () => { dragging = false; });

    const closeBtn = document.getElementById('oas-close');
    closeBtn.addEventListener('click', () => {
      window.__OLM_IS_AUTO_RUNNING__ = false;
      panel.remove();
      createBubble();
    });

    const runBtn = document.getElementById('oas-run');
    runBtn.addEventListener('click', async function () {
      if (window.__OLM_IS_AUTO_RUNNING__) {
        window.__OLM_IS_AUTO_RUNNING__ = false;
        log('⏹️ Đã dừng tự động.');
        return;
      }

      window.__OLM_IS_AUTO_RUNNING__ = true;
      this.textContent = 'Đang làm bài... (bấm để dừng)';
      this.style.opacity = '0.85';

      try {
        // Nếu vừa bấm "Xóa lịch sử làm bài": lần chạy này làm lại từ đầu,
        // KHÔNG bỏ qua các câu đã làm (dù thanh câu hỏi còn dấu ✓/✗)
        const redoKey = pageProgressKey('redo');
        const forceRedo = !!loadRawMemory(redoKey);
        if (forceRedo) {
          clearRawMemory(redoKey);
          log('🔁 Đã xóa lịch sử làm bài — lần này sẽ làm lại từ đầu.');
        }

        if (isVideoLessonPage()) {
          const { ids, info } = extractQuizIds();
          const bank = await loadQuestionBank(ids, info);
          if (bank.length) log(`📦 Đã nạp sẵn ${bank.length} câu hỏi trong video.`);
          else log('ℹ️ Chưa bắt được gói câu hỏi — sẽ tự học câu hỏi khi video phát tới.');
          await watchVideoNaturalLoop(bank, log, this, forceRedo);
          log('🎬 Kết thúc chế độ video.');
          return;
        }

        log('🔍 Đang lấy danh sách câu hỏi...');
        const { ids, info } = extractQuizIds();
        const bank = await loadQuestionBank(ids, info);
        if (!bank.length) {
          log('❌ Chưa bắt được gói dữ liệu câu hỏi. Hãy F5 lại trang rồi bấm lại.');
          return;
        }
        log(`📦 Đã tải ${bank.length} câu hỏi. Bắt đầu làm...`);

        const tabPills = queryAllDeep('button, a, span, div, [role=button]').filter(el => {
          if (!isVisible(el) || el.closest(PANEL_SEL)) return false;
          return /^\d+\s*[-–—]\s*\d+$/.test(clean(el.textContent));
        });
        const numberedPills = findNumberedQuestionPills();
        const itemBtns = queryAllDeep('#question-list .item-q, .list-question .item-q, .question-nav .item').filter(isVisible);

        const navItems = tabPills.length >= 2
          ? tabPills
          : (numberedPills.length >= 2 ? numberedPills : (itemBtns.length >= 2 ? itemBtns : null));
        const maxLoops = navItems ? navItems.length : Math.max(bank.length + 5, 40);

        // NHỚ TIẾN ĐỘ: dừng rồi bấm "Auto làm bài toàn bộ" lại sẽ chạy tiếp câu kế,
        // KHÔNG làm lại từ câu 1 (VD: đang ở câu 7, bấm dừng, bấm làm tiếp → làm tới câu 8)
        // TRỪ KHI vừa bấm "Xóa lịch sử làm bài" (forceRedo) → làm lại từ câu 1
        const stepKey = pageProgressKey('steps');
        let doneSteps = new Set(forceRedo ? [] : (loadDoneMemory(stepKey) || []));
        if (navItems && !forceRedo) {
          const anyMark = navItems.some(pillHasDoneMark);
          if (!anyMark && doneSteps.size >= Math.max(navItems.length - 1, 3)) {
            doneSteps = new Set(); // "Luyện tập lại"/bộ câu mới → làm lại từ đầu
          }
          if (doneSteps.size > 0) {
            log(`📌 Nhớ tiến độ: bỏ qua ${doneSteps.size} câu đã làm, làm tiếp câu kế (không làm lại từ câu 1).`);
          }
        }
        let skippedDoneCount = 0;

        for (let step = 0; step < maxLoops; step++) {
          if (!window.__OLM_IS_AUTO_RUNNING__) break;
          solvedTracker = new Set();

          if (navItems && navItems[step]) {
            const pill = navItems[step];
            if (pillIsLocked(pill)) continue;
            if (!forceRedo && (doneSteps.has(step) || pillHasDoneMark(pill))) { skippedDoneCount++; continue; }
            log(`➡️ Chuyển tới câu/mục ${step + 1}/${navItems.length}...`);
            triggerClick(pill);
            await sleep(750);
          } else if (!navItems) {
            log(`📝 Đang xử lý trang ${step + 1}...`);
          }

          const freshLocal = buildAnswerBank(harvestLocalQuestionObjects());
          freshLocal.forEach(item => {
            if (!bank.some(b => b.stem === item.stem && b.qid === item.qid)) bank.push(item);
          });

          let stepSolvedCount = 0;
          for (let pass = 0; pass < 2; pass++) {
            stepSolvedCount += await solveSortExercises(bank, log);
            stepSolvedCount += await solveWordOrderExercises(bank, log);
            stepSolvedCount += await solveLinkExercises(bank, log);
            stepSolvedCount += await solveMistakeExercises(bank, log);
            stepSolvedCount += await solveGroupExercises(bank, log);
            stepSolvedCount += await solveDragFillExercises(bank, log);
            stepSolvedCount += await solveTextFillExercises(bank, log);
            stepSolvedCount += await solveOtherExercises(bank, log);
            await sleep(220);
          }

          if (stepSolvedCount > 0) {
            await clickCheckAnswerButtons(log);
            await sleep(350);
            if (navItems) {
              doneSteps.add(step);
              saveDoneMemory(stepKey, [...doneSteps]);
            }
          }

          if (!navItems) {
            const fpBefore = getPageFingerprint();
            const nextBtn = findSafeNextButton();
            if (!nextBtn) {
              log('🏁 Đã xử lý xong tất cả khung câu hỏi.');
              break;
            }
            triggerClick(nextBtn);

            let changed = false;
            for (let w = 0; w < 15; w++) {
              await sleep(200);
              if (getPageFingerprint() !== fpBefore) {
                changed = true;
                break;
              }
            }
            if (!changed) {
              log('⏹️ Đã hoàn tất trang cuối cùng.');
              break;
            }
          }
        }

        await clickCheckAnswerButtons(log);
        if (skippedDoneCount > 0) log(`⏭ Đã bỏ qua ${skippedDoneCount} câu làm rồi — chỉ làm tiếp các câu còn lại.`);
        log('✅ Đã làm xong tất cả câu!');
      } catch (err) {
        log('⚠️ Lỗi: ' + (err && err.message ? err.message : err));
      } finally {
        window.__OLM_IS_AUTO_RUNNING__ = false;
        this.textContent = '🚀 Auto làm bài toàn bộ';
        this.style.opacity = '1';
      }
    });

    const clearBtn = document.getElementById('oas-clear');
    clearBtn.addEventListener('click', async function () {
      if (window.__OLM_IS_AUTO_RUNNING__) return;
      // 1) Xóa toàn bộ tiến độ tool đã lưu (localStorage + GM storage)
      clearAllProgressMemory();
      // 2) Đặt cờ: lần chạy tới sẽ LÀM LẠI TỪ ĐẦU (bỏ qua cả dấu ✓/✗ còn trên thanh câu hỏi)
      try { saveRawMemory(pageProgressKey('redo'), [1]); } catch (e) {}
      log('🗑️ Đã xóa toàn bộ lịch sử làm bài của tool. Bấm "Auto làm bài toàn bộ" để làm lại từ đầu.');
      // 3) Thử bấm nút "Luyện tập lại" của OLM để reset trạng thái bài (xóa dấu ✓/✗, mở lại các câu)
      try {
        const resetBtn = queryAllDeep('button, a, [role=button], .btn').find(el => {
          if (!isVisible(el) || el.closest(PANEL_SEL)) return false;
          const t = clean(el.textContent);
          return /^(luyện tập lại|làm lại bài|làm lại từ đầu)$/i.test(t);
        });
        if (resetBtn) {
          triggerClick(resetBtn);
          await sleep(700);
          const confirmBtn = queryAllDeep('button, a, [role=button], .btn').find(el => {
            if (!isVisible(el) || el.closest(PANEL_SEL)) return false;
            const t = clean(el.textContent);
            return /^(đồng ý|có|xác nhận|ok|yes|làm lại|luyện tập lại)$/i.test(t);
          });
          if (confirmBtn) {
            triggerClick(confirmBtn);
            await sleep(700);
          }
          log('🔄 Đã reset bài trên OLM (Luyện tập lại). Giờ bấm "Auto làm bài toàn bộ" để làm lại từ đầu.');
        }
      } catch (e) {}
    });
  }

  function createBubble() {
    if (document.getElementById('oas-bubble') || document.getElementById('olm-auto-solver-panel')) return;
    const b = document.createElement('div');
    b.id = 'oas-bubble';
    b.textContent = '⚙';
    b.title = 'Mở OLM AUTO SOLVER';
    b.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483647;width:42px;height:42px;border-radius:50%;background:linear-gradient(135deg,#1d4ed8,#15803d);color:#fff;font-size:20px;line-height:42px;text-align:center;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.3);user-select:none;font-family:Segoe UI,Roboto,sans-serif;';
    b.addEventListener('click', () => {
      b.remove();
      createUI();
    });
    (document.body || document.documentElement).appendChild(b);
  }

  /* ==========================================================================
     8. BOOT
     ========================================================================== */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', createUI, { once: true });
  } else {
    createUI();
  }
  setTimeout(() => {
    if (!document.getElementById('olm-auto-solver-panel') && !document.getElementById('oas-bubble')) createUI();
  }, 3000);
})();
