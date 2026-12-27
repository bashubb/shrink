/* Shrink photos to PDF. Builds the PDF in the browser; photos are never uploaded. */
(function (root) {
  "use strict";
  /* Translated pages set window.PDF_T before this script; English is the fallback. {x} is filled in. */
  var T = root.PDF_T || {};
  function t(key, en, v) { return (T[key] || en).replace(/\{(\w+)\}/g, function (m, k) { return v && k in v ? v[k] : m; }); }
  function dec(x) { return String(x).replace(".", T.decimal || "."); }
  var enc = new TextEncoder();
  var SIZES = { a4: [595.28, 841.89], letter: [612, 792] };

  /* Returns {w,h (page, pt), x,y,dw,dh (image placement, pt)} */
  function layout(imgW, imgH, mode, margin) {
    if (mode === "fit") {
      var k = 0.75, w = Math.min(imgW * k, 14400), h = Math.min(imgH * k, 14400);
      return { w: w, h: h, x: 0, y: 0, dw: w, dh: h };
    }
    var base = SIZES[mode], land = imgW > imgH;
    var pw = land ? base[1] : base[0], ph = land ? base[0] : base[1];
    var aw = pw - 2 * margin, ah = ph - 2 * margin, s = Math.min(aw / imgW, ah / imgH);
    var dw = imgW * s, dh = imgH * s;
    return { w: pw, h: ph, x: (pw - dw) / 2, y: (ph - dh) / 2, dw: dw, dh: dh };
  }

  function n(x) { return String(Math.round(x * 100) / 100); }

  /* pages: [{jpeg:Uint8Array, imgW, imgH, mode, margin}] -> Uint8Array */
  function buildPdf(pages) {
    var parts = [], offsets = [], size = 0;
    function put(x) { var b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); size += b.length; }
    function obj(id, body) { offsets[id] = size; put(id + " 0 obj\n"); put(body); put("\nendobj\n"); }
    put("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    var kids = [], c = pages.length;
    for (var i = 0; i < c; i++) kids.push((3 + i * 3) + " 0 R");
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, "<< /Type /Pages /Count " + c + " /Kids [" + kids.join(" ") + "] >>");
    pages.forEach(function (p, i) {
      var L = layout(p.imgW, p.imgH, p.mode, p.margin), pid = 3 + i * 3, cid = pid + 1, iid = pid + 2;
      obj(pid, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + n(L.w) + " " + n(L.h) + "] /Resources << /XObject << /Im0 " + iid + " 0 R >> >> /Contents " + cid + " 0 R >>");
      var cs = "q " + n(L.dw) + " 0 0 " + n(L.dh) + " " + n(L.x) + " " + n(L.y) + " cm /Im0 Do Q";
      obj(cid, "<< /Length " + cs.length + " >>\nstream\n" + cs + "\nendstream");
      offsets[iid] = size;
      put(iid + " 0 obj\n<< /Type /XObject /Subtype /Image /Width " + p.imgW + " /Height " + p.imgH + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + p.jpeg.length + " >>\nstream\n");
      put(p.jpeg); put("\nendstream\nendobj\n");
    });
    var total = 3 + c * 3, xref = size;
    var x = "xref\n0 " + total + "\n0000000000 65535 f \n";
    for (var id = 1; id < total; id++) x += String(offsets[id]).padStart(10, "0") + " 00000 n \n";
    put(x + "trailer\n<< /Size " + total + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
    var out = new Uint8Array(size), pos = 0;
    parts.forEach(function (b) { out.set(b, pos); pos += b.length; });
    return out;
  }

  function fmt(bytes) { return bytes >= 1e6 ? dec(Math.round(bytes / 1e4) / 100) + " MB" : Math.round(bytes / 1000) + " KB"; }
  function parseLimit(s) { s = String(s || "").trim().replace(",", "."); if (!/^\d+(\.\d+)?$/.test(s)) return null; var v = parseFloat(s); return v > 0 ? v : null; }

  root.PdfMath = { layout: layout, buildPdf: buildPdf, fmt: fmt, parseLimit: parseLimit };
  if (typeof document === "undefined") return;

  var $ = function (id) { return document.getElementById(id); };
  var input = $("file"), drop = $("drop"), listEl = $("pages"), listCard = $("list-card"), sizeEl = $("pdf-size"),
      status = $("status"), dl = $("download"), mode = $("page-size"), qual = $("quality"), limitEl = $("limit"), nameEl = $("name"),
      verdict = $("verdict"), cta = $("tool-cta"), busy = $("busy");
  var items = [], nextId = 1, token = 0, url = null;

  function loadBitmap(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: "from-image" }).catch(function () { return viaImage(file); });
    }
    return viaImage(file);
  }
  function viaImage(file) {
    return new Promise(function (ok, bad) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () { ok(im); URL.revokeObjectURL(u); };
      im.onerror = function () { URL.revokeObjectURL(u); bad(new Error("decode")); };
      im.src = u;
    });
  }
  function dimsOf(b) { return { w: b.width || b.naturalWidth, h: b.height || b.naturalHeight }; }

  function toJpeg(bmp, maxEdge, q) {
    var d = dimsOf(bmp), s = Math.min(1, maxEdge / Math.max(d.w, d.h));
    var w = Math.max(1, Math.round(d.w * s)), h = Math.max(1, Math.round(d.h * s));
    var cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    var cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, w, h); cx.drawImage(bmp, 0, 0, w, h);
    return new Promise(function (ok, bad) {
      cv.toBlob(function (bl) { if (!bl) return bad(new Error("encode")); bl.arrayBuffer().then(function (ab) { ok({ jpeg: new Uint8Array(ab), w: w, h: h }); }); }, "image/jpeg", q);
    });
  }

  function renderList() {
    listEl.replaceChildren();
    items.forEach(function (it, i) {
      var li = document.createElement("li");
      var img = document.createElement("img"); img.src = it.thumb; img.alt = ""; img.width = 48; img.height = 48;
      var nm = document.createElement("span"); nm.textContent = (i + 1) + ". " + it.file.name; nm.className = "pname";
      li.appendChild(img); li.appendChild(nm);
      function btn(t, label, fn, dis) { var b = document.createElement("button"); b.type = "button"; b.textContent = t; b.setAttribute("aria-label", label + " " + it.file.name); b.disabled = !!dis; b.onclick = fn; li.appendChild(b); }
      btn(t("up", "Up"), t("moveUp", "Move up"), function () { items.splice(i - 1, 0, items.splice(i, 1)[0]); renderList(); rebuild(); }, i === 0);
      btn(t("down", "Down"), t("moveDown", "Move down"), function () { items.splice(i + 1, 0, items.splice(i, 1)[0]); renderList(); rebuild(); }, i === items.length - 1);
      btn(t("remove", "Remove"), t("remove", "Remove"), function () { items.splice(i, 1); renderList(); rebuild(); });
      listEl.appendChild(li);
    });
    listCard.hidden = items.length === 0;
  }

  function settings() {
    var small = qual.value === "small";
    return { maxEdge: small ? 1600 : 4000, q: small ? 0.7 : 0.92 };
  }

  function rebuild() {
    var my = ++token;
    verdict.hidden = true; cta.hidden = true; dl.hidden = true; sizeEl.textContent = "";
    if (!items.length) { status.textContent = ""; return; }
    busy.hidden = false; status.textContent = t("building", "Building your PDF…");
    var st = settings(), margin = mode.value === "fit" ? 0 : 24, chain = Promise.resolve([]);
    items.forEach(function (it) {
      chain = chain.then(function (acc) {
        var key = st.maxEdge + "/" + st.q;
        if (it.cache && it.cache.key === key) { acc.push(it.cache); return acc; }
        return loadBitmap(it.file).then(function (bmp) { return toJpeg(bmp, st.maxEdge, st.q); }).then(function (r) {
          it.cache = { key: key, jpeg: r.jpeg, imgW: r.w, imgH: r.h }; acc.push(it.cache); return acc;
        });
      });
    });
    chain.then(function (pages) {
      if (my !== token) return;
      var pdf = buildPdf(pages.map(function (p) { return { jpeg: p.jpeg, imgW: p.imgW, imgH: p.imgH, mode: mode.value, margin: margin }; }));
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(new Blob([pdf], { type: "application/pdf" }));
      dl.href = url; dl.download = (nameEl.value.trim().replace(/[\\/:*?"<>|]/g, "") || t("file", "photos")) + ".pdf"; dl.hidden = false;
      busy.hidden = true;
      status.textContent = pages.length + " " + (pages.length === 1 ? t("page", "page") : t("pages", "pages"));
      sizeEl.textContent = fmt(pdf.length);
      sizeEl.dataset.bytes = String(pdf.length);
      limitCheck();
    }).catch(function () {
      if (my !== token) return;
      busy.hidden = true; status.textContent = t("unreadable", "One of the photos could not be read in this browser. HEIC photos work in Safari; in other browsers convert them to JPG first.");
    });
  }

  function limitCheck() {
    var bytes = Number(sizeEl.dataset.bytes || 0), lim = parseLimit(limitEl.value);
    limitEl.setAttribute("aria-invalid", limitEl.value.trim() !== "" && lim === null ? "true" : "false");
    if (!bytes || lim === null) { verdict.hidden = true; cta.hidden = true; return; }
    var over = bytes > lim * 1e6;
    verdict.hidden = false; verdict.className = "verdict " + (over ? "warn" : "ok");
    verdict.textContent = over ? t("over", "Over {limit} MB by {by}. Try the smaller quality, or fewer photos.", { limit: dec(lim), by: fmt(bytes - lim * 1e6) }) : t("fits", "Fits under {limit} MB.", { limit: dec(lim) });
    cta.hidden = !over;
  }

  function add(list) {
    Array.prototype.forEach.call(list || [], function (file) {
      if (!/^image\//.test(file.type) && !/\.(heic|heif|jpe?g|png|webp|gif)$/i.test(file.name)) return;
      var it = { id: nextId++, file: file, thumb: "" };
      items.push(it);
      loadBitmap(file).then(function (bmp) {
        var cv = document.createElement("canvas"); cv.width = 96; cv.height = 96; var cx = cv.getContext("2d"), d = dimsOf(bmp), s = Math.max(96 / d.w, 96 / d.h);
        cx.drawImage(bmp, (96 - d.w * s) / 2, (96 - d.h * s) / 2, d.w * s, d.h * s); it.thumb = cv.toDataURL("image/jpeg", 0.7); renderList();
      }).catch(function () { it.thumb = ""; renderList(); });
    });
    renderList(); rebuild();
  }
  input.addEventListener("change", function () { add(input.files); input.value = ""; });
  ["dragenter", "dragover"].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add("over"); }); });
  ["dragleave", "drop"].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove("over"); }); });
  drop.addEventListener("drop", function (e) { add(e.dataTransfer && e.dataTransfer.files); });
  mode.addEventListener("change", rebuild); qual.addEventListener("change", rebuild);
  limitEl.addEventListener("input", limitCheck);
  nameEl.addEventListener("input", function () { if (!dl.hidden) dl.download = (nameEl.value.trim().replace(/[\\/:*?"<>|]/g, "") || t("file", "photos")) + ".pdf"; });
  $("clear").addEventListener("click", function () { items = []; renderList(); rebuild(); });
})(typeof window !== "undefined" ? window : globalThis);
