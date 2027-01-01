(function () {
  "use strict";

  // Deploy Code.gs as a Web App ("Execute as: Me", "Who has access: Anyone")
  // and paste its /exec URL below. Leave empty for local Preview Mode.
  const CONFIG = {
    endpoint:
      "https://script.google.com/macros/s/AKfycbyAxE7ekg9Gp_9lx9N18hXFrArGd0Qr0q-bh7YpR7Wv9JHg96VEkjOOR4Dh4t48MdIUrw/exec",
    maxFileMB: 2,
    maxTotalMB: 4,
    allowedTypes: ["image/jpeg", "image/png", "image/webp", "application/pdf"],
    allowedLabel: "JPG, PNG, WEBP, or PDF"
  };

  const MB = 1024 * 1024;
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const DOC_LABELS = { idCard: "COLLEGE ID CARD", paymentProof: "PAYMENT PROOF" };
  const EXTRA_CODES = [
    "+971", "+966", "+974", "+965", "+968", "+973", "+880", "+977", "+92",
    "+93", "+98", "+20", "+234", "+60", "+65", "+61", "+44", "+1", "+49",
    "+33", "+90", "+81", "+82", "+86"
  ];

  const PHONE_RULES = {
    "+91": { max: 10, ph: "10-digit number", mode: "numeric", clean: (v) => v.replace(/\D/g, "").slice(0, 10), test: (v) => /^[6-9]\d{9}$/.test(v), empty: "Enter your 10-digit WhatsApp number.", bad: "Enter a valid 10-digit Indian WhatsApp number." },
    other: { max: 16, ph: "+Code & number", mode: "tel", clean: (v) => v.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "").slice(0, 16), test: (v) => /^\+\d{7,15}$/.test(v), empty: "Enter your WhatsApp number.", bad: "Start with + and country code (e.g. +31612345678)." },
    default: { max: 15, ph: "WhatsApp number", mode: "numeric", clean: (v) => v.replace(/\D/g, "").slice(0, 15), test: (v) => /^\d{6,15}$/.test(v), empty: "Enter your WhatsApp number.", bad: "Enter a valid WhatsApp number (6–15 digits)." }
  };

  const phoneRule = (code) => PHONE_RULES[code] || PHONE_RULES.default;
  const formatBytes = (b) => (b < 1024 ? `${b} B` : b < MB ? `${(b / 1024).toFixed(1)} KB` : `${(b / MB).toFixed(2)} MB`);
  const isUrl = (v) => { try { return /^https?:$/.test(new URL(v).protocol); } catch { return false; } };

  const toBase64 = (file) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || "").replace(/^.*,/, ""));
    r.onerror = () => reject(new Error(`Could not read file: ${file.name}`));
    r.readAsDataURL(file);
  });

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try { await navigator.clipboard.writeText(text); return true; } catch { /* fallback */ }
    }
    const ta = Object.assign(document.createElement("textarea"), { value: text, readOnly: true });
    ta.style.cssText = "position:fixed;left:-9999px";
    document.body.appendChild(ta);
    ta.select();
    try { return document.execCommand("copy"); } finally { ta.remove(); }
  }

  function init() {
    const $ = (id) => document.getElementById(id);
    const form = $("mlcMembershipForm");
    if (!form) return;

    const confirmation = $("membershipConfirmation");
    const submitBtn = $("submitMembershipBtn");
    const submitLabel = submitBtn?.querySelector(".btn-text");
    const formAlert = $("formAlert");
    const countrySelect = $("countryCode");
    const mobileInput = $("mobile");
    const courseSelect = $("course");
    const otherField = $("otherCourseField");
    const otherInput = $("otherCourse");
    const modal = $("filePreviewModal");
    const modalImg = $("fileModalImage");
    const modalFrame = $("fileModalFrame");
    const modalClose = $("fileModalClose");

    const files = new Map();
    const urls = new Map();
    let restoreFocus = null;

    // Populate international country codes + Other
    if (countrySelect) {
      [...EXTRA_CODES.map((c) => [c, c]), ["other", "Other"]].forEach(([val, label]) =>
        countrySelect.add(new Option(label, val))
      );
    }

    const wrapOf = (el) => el?.closest(".app-field, .app-check-wrap");
    const getFile = (id) => files.get(id) || $(id)?.files?.[0] || null;
    const setAlert = (msg) => { formAlert.textContent = msg || ""; formAlert.hidden = !msg; };
    const revokeUrl = (id) => { if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); } };

    function setError(el, msg) {
      const wrap = wrapOf(el);
      const err = wrap?.querySelector(".field-error");
      wrap?.classList.toggle("is-invalid", Boolean(msg));
      if (err) { err.textContent = msg || ""; err.hidden = !msg; }
    }

    function showView(isConfirmation) {
      form.hidden = isConfirmation;
      confirmation.hidden = !isConfirmation;
      (isConfirmation ? confirmation : form).scrollIntoView({ behavior: "smooth", block: isConfirmation ? "center" : "start" });
    }

    // ---- File preview modal ----
    function openPreview(id) {
      const file = files.get(id);
      const url = urls.get(id);
      if (!file || !url) return;

      restoreFocus = document.activeElement;
      const label = DOC_LABELS[id] || "DOCUMENT PREVIEW";
      $("fileModalLabel").textContent = label;
      $("fileModalTitle").textContent = `${file.name} · ${formatBytes(file.size)}`;
      $("fileModalOpenTab").href = url;

      const isImg = file.type.startsWith("image/");
      modalImg.hidden = !isImg;
      modalFrame.hidden = isImg;
      if (isImg) { modalFrame.removeAttribute("src"); modalImg.src = url; modalImg.alt = `${label}: ${file.name}`; }
      else { modalImg.removeAttribute("src"); modalFrame.src = url; }

      modal.hidden = false;
      document.body.classList.add("modal-open");
      modalClose?.focus();
    }

    function closePreview() {
      if (modal.hidden) return;
      modal.hidden = true;
      document.body.classList.remove("modal-open");
      [modalImg, modalFrame].forEach((el) => { el.hidden = true; el.removeAttribute("src"); });
      restoreFocus?.focus?.();
      restoreFocus = null;
    }

    modal.addEventListener("click", (e) => { if (e.target.closest('[data-close-modal="true"]')) closePreview(); });
    modalClose.addEventListener("click", closePreview);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePreview(); });

    // ---- Upload zones ----
    function renderPreview(zone, id, file) {
      revokeUrl(id);
      const thumb = zone.querySelector(".upload-thumb");
      const pdfIcon = zone.querySelector(".upload-file-icon");
      zone.classList.toggle("has-file", Boolean(file));
      zone.querySelector(".upload-preview").hidden = !file;

      if (!file) { thumb.hidden = pdfIcon.hidden = true; thumb.removeAttribute("src"); return; }

      const url = URL.createObjectURL(file);
      const isImg = file.type.startsWith("image/");
      urls.set(id, url);
      zone.querySelector(".upload-file-name").textContent = file.name;
      zone.querySelector(".upload-file-meta").textContent = `${isImg ? "Image" : "PDF"} · ${formatBytes(file.size)} · Click to view`;
      thumb.hidden = !isImg;
      pdfIcon.hidden = isImg;
      if (isImg) { thumb.src = url; thumb.alt = `${file.name} preview`; } else { thumb.removeAttribute("src"); }
    }

    function validateFile(id) {
      const input = $(id);
      const file = getFile(id);
      if (!file) return setError(input, "Please attach this document."), false;
      if (!CONFIG.allowedTypes.includes(file.type)) return setError(input, `Unsupported format. Upload ${CONFIG.allowedLabel}.`), false;
      if (file.size > CONFIG.maxFileMB * MB) return setError(input, `File is ${formatBytes(file.size)}. Maximum size is ${CONFIG.maxFileMB} MB.`), false;
      return setError(input, ""), true;
    }

    form.querySelectorAll(".upload-zone").forEach((zone) => {
      const input = zone.querySelector('input[type="file"]');
      const { id } = input;
      const accept = (file) => {
        if (!file) return;
        files.set(id, file);
        try { const dt = new DataTransfer(); dt.items.add(file); input.files = dt.files; } catch { /* Map fallback */ }
        renderPreview(zone, id, file);
        validateFile(id);
      };

      input.addEventListener("change", () => accept(input.files?.[0]));
      zone.querySelector(".upload-open-btn").addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openPreview(id); });
      zone.querySelector(".upload-remove").addEventListener("click", (e) => {
        e.preventDefault(); e.stopPropagation();
        files.delete(id); input.value = "";
        renderPreview(zone, id, null); setError(input, "");
      });
      ["dragenter", "dragover"].forEach((t) => zone.addEventListener(t, (e) => { e.preventDefault(); zone.classList.add("is-dragover"); }));
      ["dragleave", "dragend", "drop"].forEach((t) => zone.addEventListener(t, (e) => { e.preventDefault(); zone.classList.remove("is-dragover"); }));
      zone.addEventListener("drop", (e) => accept(e.dataTransfer?.files?.[0]));
    });

    // ---- Dynamic controls ----
    function syncMobile() {
      const r = phoneRule(countrySelect?.value);
      mobileInput.maxLength = r.max;
      mobileInput.placeholder = r.ph;
      mobileInput.inputMode = r.mode;
      const cleaned = r.clean(mobileInput.value);
      if (mobileInput.value !== cleaned) mobileInput.value = cleaned;
    }

    function syncOtherCourse(focus) {
      const isOther = courseSelect.value === "Other";
      otherField.hidden = !isOther;
      otherInput.required = isOther;
      if (isOther) { if (focus) otherInput.focus(); }
      else { otherInput.value = ""; setError(otherInput, ""); }
    }

    mobileInput.addEventListener("input", syncMobile);
    countrySelect?.addEventListener("change", () => {
      syncMobile();
      if (mobileInput.value.trim() || wrapOf(mobileInput)?.classList.contains("is-invalid")) validateField("mobile");
    });
    courseSelect.addEventListener("change", () => syncOtherCourse(true));
    syncOtherCourse(false);

    // ---- Validation ----
    const validators = {
      fullName: (v) => (!v ? "Enter your full name." : v.length < 2 ? "Name must be at least 2 characters." : ""),
      email: (v) => (!v ? "Enter your email address." : !EMAIL_RE.test(v) ? "Enter a valid email address." : ""),
      mobile: (v) => { const r = phoneRule(countrySelect?.value); return !v ? r.empty : !r.test(v) ? r.bad : ""; },
      course: (v) => (!v ? "Select your course." : ""),
      otherCourse: (v) => (courseSelect.value !== "Other" ? "" : !v ? "Please specify your course or degree." : v.length < 2 ? "Enter at least 2 characters." : ""),
      branch: (v) => (!v ? "Enter your branch or department." : v.length < 2 ? "Enter at least 2 characters." : ""),
      year: (v) => (!v ? "Select your year of study." : ""),
      enrollment: (v) => (!v ? "Enter your enrollment number." : v.length < 4 ? "Enrollment number looks too short." : ""),
      faculty: (v) => (!v ? "Enter your faculty number." : v.length < 4 ? "Faculty number looks too short." : ""),
      profileUrl: (v) => (v && !isUrl(v) ? "Include https:// (e.g. https://github.com/username)." : ""),
      idCard: null,
      paymentProof: null,
      declaration: (_, el) => (el.checked ? "" : "Please confirm your details before submitting.")
    };

    const fieldOrder = Object.keys(validators);
    const validateField = (id) => {
      const el = $(id);
      if (el.type === "file") return validateFile(id);
      const msg = validators[id](el.value.trim(), el);
      setError(el, msg);
      return !msg;
    };

    fieldOrder.forEach((id) => {
      const el = $(id);
      if (el.type === "file") return;
      const evt = el.tagName === "SELECT" || el.type === "checkbox" ? "change" : "input";
      el.addEventListener(evt, () => { if (wrapOf(el)?.classList.contains("is-invalid")) validateField(id); });
      el.addEventListener("blur", () => { if (el.value.trim() || el.checked) validateField(id); });
    });

    // ---- Receipt & reset ----
    function getValues() {
      const code = countrySelect?.value || "+91";
      const rawPhone = mobileInput.value.trim();
      const course = courseSelect.value;
      const other = otherInput.value.trim();
      return {
        fullName: $("fullName").value.trim(),
        email: $("email").value.trim(),
        mobile: code === "other" ? rawPhone : `${code} ${rawPhone}`,
        course: course === "Other" && other ? `Other (${other})` : course,
        branch: $("branch").value.trim(),
        year: $("year").value,
        enrollment: $("enrollment").value.trim().toUpperCase(),
        faculty: $("faculty").value.trim().toUpperCase(),
        profileUrl: $("profileUrl").value.trim(),
        utrId: $("utrId").value.trim(),
        _honey: form.querySelector('input[name="_honey"]')?.value || ""
      };
    }

    function renderConfirmation(isPreview, v, idFile, payFile) {
      const badge = $("confirmationBadge");
      badge.textContent = isPreview ? "PREVIEW MODE · NOT SENT" : "SUBMITTED";
      badge.classList.toggle("is-preview", isPreview);
      $("confirmationHeading").textContent = isPreview ? "Application Validated." : "Application Received.";
      $("confirmationCopy").textContent = isPreview
        ? "All fields and documents passed client-side checks. No endpoint is connected yet, so nothing was sent."
        : "Thank you for applying to the AMU Machine Learning Club. Shortlisted candidates will be contacted via email.";

      const rows = [
        ["Name", v.fullName],
        ["Email", v.email],
        ["Phone (WhatsApp)", v.mobile],
        ["Program", `${v.course} · ${v.year}`],
        ["Branch", v.branch],
        ["Enrollment", v.enrollment],
        ["Faculty No.", v.faculty],
        ["ID Card", `${idFile.name} (${formatBytes(idFile.size)})`, "idCard"],
        ["Payment Proof", `${payFile.name} (${formatBytes(payFile.size)})`, "paymentProof"],
        ...(v.utrId ? [["UTR / Ref.", v.utrId]] : []),
        ...(v.profileUrl ? [["Profile", v.profileUrl]] : [])
      ];

      const list = $("receiptSummary");
      list.innerHTML = "";
      rows.forEach(([label, text, fileId]) => {
        const dt = document.createElement("dt");
        dt.textContent = label;
        const dd = document.createElement("dd");
        if (fileId && urls.has(fileId)) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "receipt-file-link";
          btn.textContent = text;
          btn.insertAdjacentHTML("beforeend", '<i class="bi bi-box-arrow-up-right" aria-hidden="true"></i>');
          btn.addEventListener("click", () => openPreview(fileId));
          dd.appendChild(btn);
        } else {
          dd.textContent = text;
        }
        list.append(dt, dd);
      });
      showView(true);
    }

    function resetAll() {
      closePreview();
      form.reset();
      syncMobile();
      syncOtherCourse(false);
      files.clear();
      form.querySelectorAll(".upload-zone").forEach((z) => renderPreview(z, z.querySelector('input[type="file"]').id, null));
      form.querySelectorAll(".is-invalid").forEach((n) => n.classList.remove("is-invalid"));
      form.querySelectorAll(".field-error").forEach((n) => { n.textContent = ""; n.hidden = true; });
      setAlert("");
    }

    const setBusy = (busy) => {
      submitBtn.disabled = busy;
      submitBtn.classList.toggle("is-busy", busy);
      if (submitLabel) submitLabel.textContent = busy ? "Submitting..." : "Submit Application";
    };

    // ---- Submit ----
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      setAlert("");
      const invalid = fieldOrder.filter((id) => !validateField(id));
      if (invalid.length) {
        setAlert("Please review the highlighted fields before submitting.");
        const el = $(invalid[0]);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        el?.focus?.({ preventScroll: true });
        return;
      }

      const idFile = getFile("idCard");
      const payFile = getFile("paymentProof");
      const total = idFile.size + payFile.size;
      if (total > CONFIG.maxTotalMB * MB) {
        setAlert(`Combined attachments are ${formatBytes(total)}. Keep total under ${CONFIG.maxTotalMB} MB so the email submits reliably.`);
        return;
      }

      const values = getValues();
      if (!CONFIG.endpoint) return renderConfirmation(true, values, idFile, payFile);

      setBusy(true);
      try {
        const [idB64, payB64] = await Promise.all([toBase64(idFile), toBase64(payFile)]);
        const res = await fetch(CONFIG.endpoint, {
          method: "POST",
          redirect: "follow",
          headers: { "Content-Type": "text/plain;charset=utf-8" }, // CORS simple request for Apps Script
          body: JSON.stringify({
            ...values,
            idCard: { name: idFile.name, type: idFile.type, base64: idB64 },
            paymentProof: { name: payFile.name, type: payFile.type, base64: payB64 }
          })
        });
        const result = await res.json().catch(() => null);
        if (!res.ok || result?.ok !== true) throw new Error(result?.error || result?.message || `Submission failed (HTTP ${res.status}).`);
        renderConfirmation(false, values, idFile, payFile);
      } catch (err) {
        setAlert(err?.message || "Could not submit your application right now. Please try again.");
        console.error("Membership form submission failed:", err);
      } finally {
        setBusy(false);
      }
    });

    $("resetMembershipBtn").addEventListener("click", resetAll);
    $("editApplicationBtn").addEventListener("click", () => showView(false));
    $("newApplicationBtn").addEventListener("click", () => { resetAll(); showView(false); });

    // ---- Payment QR toggle ----
    const qrBtn = $("toggleQrBtn");
    const qrBox = $("qrContainer");
    qrBtn?.addEventListener("click", () => {
      const open = qrBox.hidden;
      qrBox.hidden = !open;
      qrBtn.setAttribute("aria-expanded", String(open));
      $("toggleQrTitle").textContent = open ? "Hide Payment QR" : "Show Payment QR";
      qrBtn.querySelector("small").textContent = open ? "Click to collapse" : "Click to reveal scannable code";
    });

    // ---- Copy UPI ID ----
    const copyBtn = $("copyUpiBtn");
    if (copyBtn) {
      let timer;
      copyBtn.addEventListener("click", async () => {
        if (!(await copyText($("upiIdText").textContent.trim()))) return;
        copyBtn.classList.add("is-copied");
        copyBtn.querySelector("span").textContent = "Copied";
        copyBtn.querySelector("i").className = "bi bi-check2";
        clearTimeout(timer);
        timer = setTimeout(() => {
          copyBtn.classList.remove("is-copied");
          copyBtn.querySelector("span").textContent = "Copy";
          copyBtn.querySelector("i").className = "bi bi-copy";
        }, 1800);
      });
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
