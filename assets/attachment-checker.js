/* Shrink attachment checker. Runs in the browser; files are never uploaded. */
(function (root) {
  "use strict";
  var MB = 1000000;

  function fit(totalBytes, limitMB, email) {
    var eff = email ? totalBytes * 4 / 3 : totalBytes;
    var limit = limitMB * MB;
    var over = eff - limit;
    return { effective: eff, limit: limit, fits: over <= 0, overBytes: over, shrinkPct: over > 0 ? (1 - limit / eff) * 100 : 0 };
  }

  function fmt(bytes) {
    if (bytes >= MB) return (Math.round(bytes / MB * 100) / 100) + " MB";
    return Math.round(bytes / 1000) + " KB";
  }

  function parseLimit(s) {
    s = String(s || "").trim().replace(",", ".");
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    var v = parseFloat(s);
    return v > 0 && isFinite(v) ? v : null;
  }

  root.AttachmentMath = { fit: fit, fmt: fmt, parseLimit: parseLimit };
  if (typeof document === "undefined") return;

  var files = [], nextId = 1;
  var $ = function (id) { return document.getElementById(id); };
  var input = $("file"), drop = $("drop"), body = $("rows"), total = $("total"), limitEl = $("limit"),
      emailEl = $("email"), verdict = $("verdict"), listCard = $("list-card"), cta = $("tool-cta"), limitErr = $("limit-err");

  function td(text, cls) { var c = document.createElement("td"); c.textContent = text; if (cls) c.className = cls; return c; }

  function dims(f, done) {
    var url = URL.createObjectURL(f.file);
    function end(txt) { URL.revokeObjectURL(url); done(txt); }
    if (/^image\//.test(f.file.type) || /\.(heic|heif|jpe?g|png|webp|gif)$/i.test(f.file.name)) {
      var img = new Image();
      img.onload = function () { end(img.naturalWidth + " × " + img.naturalHeight + " px"); };
      img.onerror = function () { end("not readable here"); };
      img.src = url;
    } else if (/^video\//.test(f.file.type) || /\.(mov|mp4|m4v)$/i.test(f.file.name)) {
      var v = document.createElement("video");
      v.preload = "metadata"; v.muted = true;
      v.onloadedmetadata = function () {
        var s = Math.round(v.duration || 0), m = Math.floor(s / 60);
        end((v.videoWidth ? v.videoWidth + " × " + v.videoHeight + " px, " : "") + m + ":" + String(s % 60).padStart(2, "0"));
      };
      v.onerror = function () { end("not readable here"); };
      v.src = url;
    } else { end("—"); }
  }

  function kind(f) {
    var t = f.file.type;
    if (/^image\//.test(t)) return "Photo";
    if (/^video\//.test(t)) return "Video";
    if (t === "application/pdf" || /\.pdf$/i.test(f.file.name)) return "PDF";
    return "File";
  }

  function render() {
    body.replaceChildren();
    var sum = 0;
    files.slice().sort(function (a, b) { return b.file.size - a.file.size; }).forEach(function (f) {
      sum += f.file.size;
      var tr = document.createElement("tr");
      var first = td(f.file.name);
      var sub = document.createElement("div"); sub.className = "muted"; sub.style.fontSize = "14px";
      sub.textContent = kind(f) + (f.dim ? " · " + f.dim : "");
      first.appendChild(sub); tr.appendChild(first);
      tr.appendChild(td(fmt(f.file.size), "num"));
      var c = document.createElement("td"); c.className = "num";
      var b = document.createElement("button"); b.type = "button"; b.textContent = "Remove";
      b.setAttribute("aria-label", "Remove " + f.file.name);
      b.onclick = function () { files = files.filter(function (x) { return x.id !== f.id; }); render(); };
      c.appendChild(b); tr.appendChild(c); body.appendChild(tr);
    });
    total.textContent = fmt(sum);
    listCard.hidden = files.length === 0;
    update(sum);
  }

  function update(sum) {
    var lim = parseLimit(limitEl.value);
    limitEl.setAttribute("aria-invalid", lim === null ? "true" : "false");
    limitErr.textContent = lim === null ? "Enter a size in MB, for example 25." : "";
    if (!files.length || lim === null) { verdict.hidden = true; cta.hidden = true; return; }
    var r = fit(sum, lim, emailEl.checked);
    verdict.hidden = false;
    verdict.className = "verdict " + (r.fits ? "ok" : "warn");
    verdict.replaceChildren();
    var h = document.createElement("h2"), p = document.createElement("p");
    if (r.fits) {
      h.textContent = "Fits under " + lim + " MB";
      p.textContent = "Total " + fmt(r.effective) + (emailEl.checked ? " after email encoding" : "") + ", so there is " + fmt(r.limit - r.effective) + " of room left.";
    } else {
      h.textContent = "Over the limit by " + fmt(r.overBytes);
      p.textContent = "Total " + fmt(r.effective) + (emailEl.checked ? " after email encoding" : "") + " against " + lim + " MB. Together the files need to get about " + Math.ceil(r.shrinkPct) + "% smaller, or you can split them into several messages.";
    }
    verdict.appendChild(h); verdict.appendChild(p);
    cta.hidden = r.fits;
  }

  function add(list) {
    Array.prototype.forEach.call(list || [], function (file) {
      var f = { id: nextId++, file: file, dim: "" };
      files.push(f);
      dims(f, function (d) { f.dim = d === "—" ? "" : d; render(); });
    });
    render();
  }

  input.addEventListener("change", function () { add(input.files); input.value = ""; });
  ["dragenter", "dragover"].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add("over"); }); });
  ["dragleave", "drop"].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove("over"); }); });
  drop.addEventListener("drop", function (e) { add(e.dataTransfer && e.dataTransfer.files); });
  limitEl.addEventListener("input", render);
  emailEl.addEventListener("change", render);
  Array.prototype.forEach.call(document.querySelectorAll("[data-limit]"), function (b) {
    b.addEventListener("click", function () { limitEl.value = b.getAttribute("data-limit"); render(); });
  });
  $("clear").addEventListener("click", function () { files = []; render(); });
  render();
})(typeof window !== "undefined" ? window : globalThis);
