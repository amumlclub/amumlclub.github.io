(function () {
  "use strict";

  /**
   * Membership Form Configuration (Google Apps Script Web App)
   * Deploy Code.gs as a Web App ("Execute as: Me", "Who has access: Anyone")
   * and paste its /exec URL below. Leave empty for local Preview Mode.
   */
  const CONFIG = {
    endpoint:
      "https://script.google.com/macros/s/AKfycbyAxE7ekg9Gp_9lx9N18hXFrArGd0Qr0q-bh7YpR7Wv9JHg96VEkjOOR4Dh4t48MdIUrw/exec",
    maxFileSizeMB: 2,
    maxCombinedSizeMB: 4,
    allowedTypes: ["image/jpeg", "image/png", "image/webp", "application/pdf"],
    allowedLabel: "JPG, PNG, WEBP, or PDF"
  };

  const MB = 1024 * 1024;
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const DOC_LABELS = {
    idCard: "COLLEGE ID CARD",
    paymentProof: "PAYMENT PROOF"
  };

  const PHONE_RULES = {
    "+91": {
      maxLength: 10,
      placeholder: "10-digit number",
      inputMode: "numeric",
      sanitize: (v) => v.replace(/\D/g, "").slice(0, 10),
      test: (v) => /^[6-9]\d{9}$/.test(v),
      emptyMsg: "Enter your 10-digit mobile number.",
      invalidMsg: "Enter a valid 10-digit Indian mobile number."
    },
    other: {
      maxLength: 16,
      placeholder: "+Code & number",
      inputMode: "tel",
      sanitize: (v) => v.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "").slice(0, 16),
      test: (v) => /^\+\d{7,15}$/.test(v),
      emptyMsg: "Enter your mobile number.",
      invalidMsg: "Start with + and country code (e.g. +31612345678)."
    },
    default: {
      maxLength: 15,
      placeholder: "Mobile number",
      inputMode: "numeric",
      sanitize: (v) => v.replace(/\D/g, "").slice(0, 15),
      test: (v) => /^\d{6,15}$/.test(v),
      emptyMsg: "Enter your mobile number.",
      invalidMsg: "Enter a valid mobile number (6–15 digits)."
    }
  };

  const getPhoneRule = (code) => PHONE_RULES[code] || PHONE_RULES.default;

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < MB) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / MB).toFixed(2)} MB`;
  }

  function isValidUrl(value) {
    try {
      const { protocol } = new URL(value);
      return protocol === "https:" || protocol === "http:";
    } catch {
      return false;
    }
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const str = String(reader.result || "");
        resolve(str.slice(str.indexOf(",") + 1));
      };
      reader.onerror = () => reject(new Error(`Could not read file: ${file.name}`));
      reader.readAsDataURL(file);
    });
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fall through to legacy copy
      }
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;left:-9999px";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } finally {
      ta.remove();
    }
    return ok;
  }

  function init() {
    const $ = (id) => document.getElementById(id);
    const form = $("mlcMembershipForm");
    if (!form) return;

    const confirmation = $("membershipConfirmation");
    const submitBtn = $("submitMembershipBtn");
    const submitLabel = submitBtn?.querySelector(".btn-text");
    const formAlert = $("formAlert");
    const receiptList = $("receiptSummary");
    const countrySelect = $("countryCode");
    const mobileInput = $("mobile");
    const courseSelect = $("course");
    const otherField = $("otherCourseField");
    const otherInput = $("otherCourse");

    const modal = $("filePreviewModal");
    const modalLabel = $("fileModalLabel");
    const modalTitle = $("fileModalTitle");
    const modalOpen = $("fileModalOpenTab");
    const modalClose = $("fileModalClose");
    const modalImg = $("fileModalImage");
    const modalFrame = $("fileModalFrame");

    const files = new Map();
    const objectUrls = new Map();
    let restoreFocusEl = null;

    const wrapOf = (el) => el?.closest(".app-field, .app-check-wrap");
    const getFile = (id) => files.get(id) || $(id)?.files?.[0] || null;

    function setError(el, message) {
      const wrap = wrapOf(el);
      const errEl = wrap?.querySelector(".field-error");
      wrap?.classList.toggle("is-invalid", Boolean(message));
      if (errEl) {
        errEl.textContent = message || "";
        errEl.hidden = !message;
      }
    }

    function setAlert(message) {
      if (!formAlert) return;
      formAlert.textContent = message || "";
      formAlert.hidden = !message;
    }

    function revokeUrl(id) {
      const url = objectUrls.get(id);
      if (url) {
        URL.revokeObjectURL(url);
        objectUrls.delete(id);
      }
    }

    function toggleFormView(showConfirmation) {
      form.hidden = showConfirmation;
      if (confirmation) confirmation.hidden = !showConfirmation;
      const target = showConfirmation ? confirmation : form;
      target?.scrollIntoView({ behavior: "smooth", block: showConfirmation ? "center" : "start" });
    }

    function getValues() {
      const code = countrySelect?.value || "+91";
      const rawMobile = mobileInput.value.trim();
      const courseRaw = courseSelect.value;
      const otherRaw = otherInput?.value.trim() || "";
      return {
        fullName: $("fullName").value.trim(),
        email: $("email").value.trim(),
        mobile: code === "other" ? rawMobile : `${code} ${rawMobile}`,
        course: courseRaw === "Other" && otherRaw ? `Other (${otherRaw})` : courseRaw,
        year: $("year").value,
        enrollment: $("enrollment").value.trim().toUpperCase(),
        faculty: $("faculty").value.trim().toUpperCase(),
        profileUrl: $("profileUrl").value.trim(),
        utrId: $("utrId").value.trim(),
        _honey: form.querySelector('input[name="_honey"]')?.value || ""
      };
    }

    // ---- File preview modal ----
    function openPreview(id) {
      const file = files.get(id);
      const url = objectUrls.get(id);
      if (!file || !url || !modal) return;

      restoreFocusEl = document.activeElement;
      const label = DOC_LABELS[id] || "DOCUMENT PREVIEW";
      modalLabel.textContent = label;
      modalTitle.textContent = `${file.name} · ${formatBytes(file.size)}`;
      modalOpen.href = url;

      const isImage = file.type.startsWith("image/");
      modalImg.hidden = !isImage;
      modalFrame.hidden = isImage;
      if (isImage) {
        modalFrame.removeAttribute("src");
        modalImg.src = url;
        modalImg.alt = `${label}: ${file.name}`;
      } else {
        modalImg.removeAttribute("src");
        modalFrame.src = url;
      }

      modal.hidden = false;
      document.body.classList.add("modal-open");
      modalClose?.focus();
    }

    function closePreview() {
      if (!modal || modal.hidden) return;
      modal.hidden = true;
      document.body.classList.remove("modal-open");
      modalImg.hidden = true;
      modalImg.removeAttribute("src");
      modalFrame.hidden = true;
      modalFrame.removeAttribute("src");
      restoreFocusEl?.focus?.();
      restoreFocusEl = null;
    }

    modal?.addEventListener("click", (e) => {
      if (e.target.closest('[data-close-modal="true"]')) closePreview();
    });
    modalClose?.addEventListener("click", closePreview);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closePreview();
    });

    // ---- Upload zones ----
    function renderPreview(zone, id, file) {
      revokeUrl(id);
      const preview = zone.querySelector(".upload-preview");
      const thumb = zone.querySelector(".upload-thumb");
      const pdfIcon = zone.querySelector(".upload-file-icon");

      zone.classList.toggle("has-file", Boolean(file));
      preview.hidden = !file;

      if (!file) {
        thumb.hidden = true;
        thumb.removeAttribute("src");
        pdfIcon.hidden = true;
        return;
      }

      const url = URL.createObjectURL(file);
      objectUrls.set(id, url);

      const isImage = file.type.startsWith("image/");
      zone.querySelector(".upload-file-name").textContent = file.name;
      zone.querySelector(".upload-file-meta").textContent =
        `${isImage ? "Image" : "PDF"} · ${formatBytes(file.size)} · Click to view`;

      thumb.hidden = !isImage;
      pdfIcon.hidden = isImage;
      if (isImage) {
        thumb.src = url;
        thumb.alt = `${file.name} preview`;
      } else {
        thumb.removeAttribute("src");
      }
    }

    function validateFile(id) {
      const input = $(id);
      const file = getFile(id);
      if (!file) return setError(input, "Please attach this document."), false;
      if (!CONFIG.allowedTypes.includes(file.type)) {
        return setError(input, `Unsupported format. Upload ${CONFIG.allowedLabel}.`), false;
      }
      if (file.size > CONFIG.maxFileSizeMB * MB) {
        return (
          setError(input, `File is ${formatBytes(file.size)}. Maximum size is ${CONFIG.maxFileSizeMB} MB.`),
          false
        );
      }
      return setError(input, ""), true;
    }

    form.querySelectorAll(".upload-zone").forEach((zone) => {
      const input = zone.querySelector('input[type="file"]');
      const { id } = input;

      function accept(file) {
        if (!file) return;
        files.set(id, file);
        try {
          const dt = new DataTransfer();
          dt.items.add(file);
          input.files = dt.files;
        } catch {
          // Fallback uses `files` Map
        }
        renderPreview(zone, id, file);
        validateFile(id);
      }

      input.addEventListener("change", () => accept(input.files?.[0]));
      zone.querySelector(".upload-open-btn")?.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openPreview(id);
      });
      zone.querySelector(".upload-remove")?.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        files.delete(id);
        input.value = "";
        renderPreview(zone, id, null);
        setError(input, "");
      });

      ["dragenter", "dragover"].forEach((evt) =>
        zone.addEventListener(evt, (e) => {
          e.preventDefault();
          zone.classList.add("is-dragover");
        })
      );
      ["dragleave", "dragend", "drop"].forEach((evt) =>
        zone.addEventListener(evt, (e) => {
          e.preventDefault();
          zone.classList.remove("is-dragover");
        })
      );
      zone.addEventListener("drop", (e) => accept(e.dataTransfer?.files?.[0]));
    });

    // ---- Dynamic controls ----
    function syncMobile() {
      const rule = getPhoneRule(countrySelect?.value);
      mobileInput.maxLength = rule.maxLength;
      mobileInput.placeholder = rule.placeholder;
      mobileInput.inputMode = rule.inputMode;
      const cleaned = rule.sanitize(mobileInput.value);
      if (mobileInput.value !== cleaned) mobileInput.value = cleaned;
    }

    function syncOtherCourse(shouldFocus) {
      const isOther = courseSelect.value === "Other";
      otherField.hidden = !isOther;
      otherInput.required = isOther;
      if (isOther) {
        if (shouldFocus) otherInput.focus();
      } else {
        otherInput.value = "";
        setError(otherInput, "");
      }
    }

    mobileInput.addEventListener("input", syncMobile);
    countrySelect?.addEventListener("change", () => {
      syncMobile();
      if (mobileInput.value.trim() || wrapOf(mobileInput)?.classList.contains("is-invalid")) {
        validateField("mobile");
      }
    });
    courseSelect.addEventListener("change", () => syncOtherCourse(true));
    syncOtherCourse(false);

    // ---- Validation ----
    const validators = {
      fullName: (v) =>
        !v ? "Enter your full name." : v.length < 2 ? "Name must be at least 2 characters." : "",
      email: (v) =>
        !v ? "Enter your email address." : !EMAIL_RE.test(v) ? "Enter a valid email address." : "",
      mobile: (v) => {
        const rule = getPhoneRule(countrySelect?.value);
        return !v ? rule.emptyMsg : !rule.test(v) ? rule.invalidMsg : "";
      },
      course: (v) => (!v ? "Select your course." : ""),
      otherCourse: (v) =>
        courseSelect.value !== "Other"
          ? ""
          : !v
            ? "Please specify your course, degree, or branch."
            : v.length < 2
              ? "Enter at least 2 characters."
              : "",
      year: (v) => (!v ? "Select your year of study." : ""),
      enrollment: (v) =>
        !v ? "Enter your enrollment number." : v.length < 4 ? "Enrollment number looks too short." : "",
      faculty: (v) =>
        !v ? "Enter your faculty number." : v.length < 4 ? "Faculty number looks too short." : "",
      profileUrl: (v) =>
        v && !isValidUrl(v) ? "Include https:// (e.g. https://github.com/username)." : "",
      idCard: () => null,
      paymentProof: () => null,
      declaration: (_, el) => (el.checked ? "" : "Please confirm your details before submitting.")
    };

    const fieldOrder = Object.keys(validators);

    function validateField(id) {
      const el = $(id);
      if (el.type === "file") return validateFile(id);
      const msg = validators[id](el.value.trim(), el);
      setError(el, msg);
      return !msg;
    }

    fieldOrder.forEach((id) => {
      const el = $(id);
      if (el.type === "file") return;
      const evt = el.tagName === "SELECT" || el.type === "checkbox" ? "change" : "input";
      el.addEventListener(evt, () => {
        if (wrapOf(el)?.classList.contains("is-invalid")) validateField(id);
      });
      el.addEventListener("blur", () => {
        if (el.value.trim() || (el.type === "checkbox" && el.checked)) validateField(id);
      });
    });

    // ---- Confirmation & reset ----
    function renderConfirmation(isPreview, values, idFile, paymentFile) {
      const badge = $("confirmationBadge");
      badge.textContent = isPreview ? "PREVIEW MODE · NOT SENT" : "SUBMITTED";
      badge.classList.toggle("is-preview", isPreview);
      $("confirmationHeading").textContent = isPreview
        ? "Application Validated."
        : "Application Received.";
      $("confirmationCopy").textContent = isPreview
        ? "All fields and documents passed client-side checks. No endpoint is connected yet, so nothing was sent."
        : "Thank you for applying to the AMU Machine Learning Club. Shortlisted candidates will be contacted via email.";

      const rows = [
        ["Name", values.fullName],
        ["Email", values.email],
        ["Mobile", values.mobile],
        ["Program", `${values.course} · ${values.year}`],
        ["Enrollment", values.enrollment],
        ["Faculty No.", values.faculty],
        ["ID Card", `${idFile.name} (${formatBytes(idFile.size)})`, "idCard"],
        ["Payment Proof", `${paymentFile.name} (${formatBytes(paymentFile.size)})`, "paymentProof"]
      ];
      if (values.utrId) rows.push(["UTR / Ref.", values.utrId]);
      if (values.profileUrl) rows.push(["Profile", values.profileUrl]);

      receiptList.innerHTML = "";
      rows.forEach(([label, text, fileId]) => {
        const dt = document.createElement("dt");
        dt.textContent = label;
        const dd = document.createElement("dd");
        if (fileId && objectUrls.has(fileId)) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "receipt-file-link";
          btn.textContent = text;
          const icon = document.createElement("i");
          icon.className = "bi bi-box-arrow-up-right";
          icon.setAttribute("aria-hidden", "true");
          btn.appendChild(icon);
          btn.addEventListener("click", () => openPreview(fileId));
          dd.appendChild(btn);
        } else {
          dd.textContent = text;
        }
        receiptList.append(dt, dd);
      });

      toggleFormView(true);
    }

    function resetAll() {
      closePreview();
      form.reset();
      syncMobile();
      syncOtherCourse(false);
      files.clear();
      form.querySelectorAll(".upload-zone").forEach((zone) =>
        renderPreview(zone, zone.querySelector('input[type="file"]').id, null)
      );
      form.querySelectorAll(".is-invalid").forEach((n) => n.classList.remove("is-invalid"));
      form.querySelectorAll(".field-error").forEach((n) => {
        n.textContent = "";
        n.hidden = true;
      });
      setAlert("");
    }

    function setBusy(busy) {
      submitBtn.disabled = busy;
      submitBtn.classList.toggle("is-busy", busy);
      if (submitLabel) submitLabel.textContent = busy ? "Submitting..." : "Submit Application";
    }

    // ---- Submit ----
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      setAlert("");

      const invalidIds = fieldOrder.filter((id) => !validateField(id));
      if (invalidIds.length) {
        setAlert("Please review the highlighted fields before submitting.");
        const el = $(invalidIds[0]);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        el?.focus?.({ preventScroll: true });
        return;
      }

      const idFile = getFile("idCard");
      const paymentFile = getFile("paymentProof");
      const totalBytes = idFile.size + paymentFile.size;
      if (totalBytes > CONFIG.maxCombinedSizeMB * MB) {
        setAlert(
          `Combined attachments are ${formatBytes(totalBytes)}. Keep total under ${CONFIG.maxCombinedSizeMB} MB so the email submits reliably.`
        );
        return;
      }

      const values = getValues();
      if (!CONFIG.endpoint) {
        renderConfirmation(true, values, idFile, paymentFile);
        return;
      }

      setBusy(true);
      try {
        const [idBase64, paymentBase64] = await Promise.all([
          fileToBase64(idFile),
          fileToBase64(paymentFile)
        ]);

        const body = JSON.stringify({
          ...values,
          idCard: { name: idFile.name, type: idFile.type, base64: idBase64 },
          paymentProof: { name: paymentFile.name, type: paymentFile.type, base64: paymentBase64 }
        });

        // text/plain keeps this a CORS simple request (no OPTIONS preflight for Apps Script)
        const res = await fetch(CONFIG.endpoint, {
          method: "POST",
          redirect: "follow",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body
        });
        const result = await res.json().catch(() => null);

        if (!res.ok || !result || result.ok !== true) {
          throw new Error(
            result?.error || result?.message || `Submission failed (HTTP ${res.status}). Please try again.`
          );
        }

        renderConfirmation(false, values, idFile, paymentFile);
      } catch (err) {
        setAlert(err?.message || "Could not submit your application right now. Please try again.");
        console.error("Membership form submission failed:", err);
      } finally {
        setBusy(false);
      }
    });

    $("resetMembershipBtn")?.addEventListener("click", resetAll);
    $("editApplicationBtn")?.addEventListener("click", () => toggleFormView(false));
    $("newApplicationBtn")?.addEventListener("click", () => {
      resetAll();
      toggleFormView(false);
    });

    // ---- Copy UPI ID ----
    const copyBtn = $("copyUpiBtn");
    const upiEl = $("upiIdText");
    if (copyBtn && upiEl) {
      const label = copyBtn.querySelector("span");
      const icon = copyBtn.querySelector("i");
      let timer;

      copyBtn.addEventListener("click", async () => {
        if (!(await copyText(upiEl.textContent.trim()))) return;
        copyBtn.classList.add("is-copied");
        label.textContent = "Copied";
        icon.className = "bi bi-check2";
        clearTimeout(timer);
        timer = setTimeout(() => {
          copyBtn.classList.remove("is-copied");
          label.textContent = "Copy";
          icon.className = "bi bi-copy";
        }, 1800);
      });
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
