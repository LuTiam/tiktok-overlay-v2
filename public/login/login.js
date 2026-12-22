const form = document.getElementById("authForm");
const tabLogin = document.getElementById("tabLogin");
const tabRegister = document.getElementById("tabRegister");
const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const confirmPasswordGroup = document.getElementById("confirmPasswordGroup");
const confirmPasswordInput = document.getElementById("confirmPassword");
const tiktokGroup = document.getElementById("tiktokGroup");
const tiktokInput = document.getElementById("tiktok");
const submitBtn = document.getElementById("submitBtn");
const messageEl = document.getElementById("message");
const loginCard = document.getElementById("loginCard");

const fieldEls = {
  username: {
    input: usernameInput,
    error: document.getElementById("usernameError")
  },
  password: {
    input: passwordInput,
    error: document.getElementById("passwordError")
  },
  confirmPassword: {
    input: confirmPasswordInput,
    error: document.getElementById("confirmPasswordError")
  },
  tiktok: {
    input: tiktokInput,
    error: document.getElementById("tiktokError")
  }
};

let mode = "login"; // "login" | "register"
let isSubmitting = false;

function setMessage(text = "", type = "error") {
  messageEl.textContent = text;
  messageEl.classList.remove("info", "success");
  if (text && type !== "error") {
    messageEl.classList.add(type);
  }
}

function setSubmitting(next) {
  isSubmitting = next;
  submitBtn.disabled = next;
  tabLogin.disabled = next;
  tabRegister.disabled = next;
  if (next) {
    submitBtn.textContent = mode === "register" ? "กำลังสมัครสมาชิก..." : "กำลังเข้าสู่ระบบ...";
  } else {
    submitBtn.textContent = mode === "register" ? "สมัครสมาชิก" : "เข้าสู่ระบบ";
  }
}

function setFieldError(fieldName, msg = "") {
  const pair = fieldEls[fieldName];
  if (!pair) return;
  const hasError = Boolean(msg);
  pair.input.classList.toggle("input-error", hasError);
  pair.error.textContent = msg;
  pair.error.classList.toggle("hidden", !hasError);
}

function clearAllFieldErrors() {
  Object.keys(fieldEls).forEach((key) => setFieldError(key, ""));
}

function resetPasswordVisibility() {
  document.querySelectorAll(".toggle-pw").forEach((btn) => {
    const input = document.getElementById(btn.dataset.target);
    const icon = btn.querySelector(".material-symbols-outlined");
    if (input) input.type = "password";
    btn.setAttribute("aria-pressed", "false");
    btn.setAttribute("aria-label", "ดูรหัสผ่าน");
    if (icon) icon.textContent = "visibility";
  });
}

function setMode(nextMode) {
  if (isSubmitting) return;
  mode = nextMode;
  const isRegister = mode === "register";
  tabLogin.classList.toggle("active", !isRegister);
  tabRegister.classList.toggle("active", isRegister);
  tabLogin.setAttribute("aria-selected", String(!isRegister));
  tabRegister.setAttribute("aria-selected", String(isRegister));

  passwordInput.autocomplete = isRegister ? "new-password" : "current-password";
  confirmPasswordGroup.classList.toggle("hidden", !isRegister);
  if (!isRegister) confirmPasswordInput.value = "";

  tiktokGroup.classList.toggle("hidden", !isRegister);
  submitBtn.textContent = isRegister ? "สมัครสมาชิก" : "เข้าสู่ระบบ";
  clearAllFieldErrors();
  resetPasswordVisibility();
  setMessage("");
}

document.querySelectorAll(".toggle-pw").forEach((btn) => {
  const icon = btn.querySelector(".material-symbols-outlined");
  btn.addEventListener("click", () => {
    const input = document.getElementById(btn.dataset.target);
    if (!input) return;
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    btn.setAttribute("aria-pressed", String(show));
    btn.setAttribute("aria-label", show ? "ซ่อนรหัสผ่าน" : "ดูรหัสผ่าน");
    if (icon) icon.textContent = show ? "visibility_off" : "visibility";
  });
});

Object.entries(fieldEls).forEach(([key, pair]) => {
  pair.input.addEventListener("input", () => {
    setFieldError(key, "");
    setMessage("");
  });
});

tabLogin.addEventListener("click", () => setMode("login"));
tabRegister.addEventListener("click", () => setMode("register"));

function validateForm() {
  clearAllFieldErrors();
  const username = usernameInput.value.trim().toLowerCase();
  const password = passwordInput.value;
  const confirmPassword = confirmPasswordInput.value;
  let valid = true;

  if (mode === "register") {
    if (!/^[a-z0-9_]{3,30}$/.test(username)) {
      setFieldError("username", "username ต้องเป็น a-z, 0-9, _ ความยาว 3-30 ตัว");
      valid = false;
    }
    if (password.length < 6) {
      setFieldError("password", "รหัสผ่านต้องอย่างน้อย 6 ตัวอักษร");
      valid = false;
    }
    if (password !== confirmPassword) {
      setFieldError("confirmPassword", "รหัสผ่านกับยืนยันรหัสผ่านไม่ตรงกัน");
      valid = false;
    }
  } else {
    if (!username) {
      setFieldError("username", "กรุณากรอกชื่อผู้ใช้");
      valid = false;
    }
    if (!password) {
      setFieldError("password", "กรุณากรอกรหัสผ่าน");
      valid = false;
    }
  }

  if (!valid) {
    const firstErrorKey = Object.keys(fieldEls).find(
      (k) => !fieldEls[k].error.classList.contains("hidden")
    );
    fieldEls[firstErrorKey]?.input.focus();
  }
  return valid;
}

function applyServerFieldError(errorText = "") {
  const text = String(errorText);
  if (text.includes("username")) {
    setFieldError("username", text);
    return true;
  }
  if (text.includes("รหัสผ่าน") && !text.includes("ชื่อผู้ใช้")) {
    setFieldError("password", text);
    return true;
  }
  if (text.includes("ชื่อผู้ใช้หรือรหัสผ่าน")) {
    setFieldError("username", "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
    setFieldError("password", "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
    return true;
  }
  return false;
}

function finishAuth(data) {
  localStorage.setItem("token", data.token);
  setMessage("เข้าสู่ระบบสำเร็จ กำลังพาไปหน้า Admin...", "success");
  window.location.href = "/admin/admin.html";
}

async function submitAuth(url, payload) {
  if (isSubmitting) return;
  setSubmitting(true);
  setMessage("กำลังดำเนินการ...", "info");

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data.error || "ทำรายการไม่สำเร็จ";
      if (!applyServerFieldError(msg)) {
        setMessage(msg, "error");
      } else {
        setMessage("");
      }
      setSubmitting(false);
      return;
    }
    finishAuth(data);
  } catch {
    setMessage("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้", "error");
    setSubmitting(false);
  }
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  if (isSubmitting || !validateForm()) return;

  const username = usernameInput.value.trim().toLowerCase();
  const password = passwordInput.value;
  const tiktokUsername = tiktokInput.value.trim();

  if (mode === "register") {
    submitAuth("/api/auth/register", { username, password, tiktokUsername });
  } else {
    submitAuth("/api/auth/login", { username, password });
  }
});

async function initGoogle() {
  try {
    const res = await fetch("/api/config");
    const { googleClientId } = await res.json();
    if (!googleClientId) return;

    const waitGsi = () => {
      if (!window.google?.accounts?.id) {
        setTimeout(waitGsi, 150);
        return;
      }
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: (response) =>
          submitAuth("/api/auth/google", { credential: response.credential })
      });
      window.google.accounts.id.renderButton(document.getElementById("googleBtn"), {
        theme: "filled_black",
        size: "large",
        text: "signin_with",
        width: 348
      });
    };
    waitGsi();
  } catch {
    // ข้ามหากยังไม่ได้ตั้งค่า Google Client ID
  }
}

function initMouseEffect() {
  const glow = document.getElementById("mouseGlow");
  if (!glow) return;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coarsePointer = window.matchMedia("(hover: none), (pointer: coarse)").matches;
  if (reducedMotion || coarsePointer) return;

  document.body.classList.add("has-mouse-glow");

  let targetX = window.innerWidth * 0.5;
  let targetY = window.innerHeight * 0.35;
  let currentX = targetX;
  let currentY = targetY;
  let rafId = null;

  const render = () => {
    currentX += (targetX - currentX) * 0.14;
    currentY += (targetY - currentY) * 0.14;

    glow.style.setProperty("--mx", `${currentX.toFixed(1)}px`);
    glow.style.setProperty("--my", `${currentY.toFixed(1)}px`);

    if (Math.abs(targetX - currentX) > 0.4 || Math.abs(targetY - currentY) > 0.4) {
      rafId = requestAnimationFrame(render);
    } else {
      rafId = null;
    }
  };

  const scheduleRender = () => {
    if (!rafId) rafId = requestAnimationFrame(render);
  };

  window.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType && e.pointerType !== "mouse") return;
      targetX = e.clientX;
      targetY = e.clientY;
      glow.classList.add("is-active");
      scheduleRender();

      if (loginCard) {
        const rect = loginCard.getBoundingClientRect();
        const insideX = e.clientX - rect.left;
        const insideY = e.clientY - rect.top;
        if (
          insideX >= -60 &&
          insideX <= rect.width + 60 &&
          insideY >= -60 &&
          insideY <= rect.height + 60
        ) {
          const px = Math.max(0, Math.min(1, insideX / rect.width));
          const py = Math.max(0, Math.min(1, insideY / rect.height));
          const ry = ((px - 0.5) * 6).toFixed(2);
          const rx = ((0.5 - py) * 6).toFixed(2);
          loginCard.style.setProperty("--card-mx", `${(px * 100).toFixed(1)}%`);
          loginCard.style.setProperty("--card-my", `${(py * 100).toFixed(1)}%`);
          loginCard.style.setProperty("--rx", `${rx}deg`);
          loginCard.style.setProperty("--ry", `${ry}deg`);
        } else {
          loginCard.style.setProperty("--rx", "0deg");
          loginCard.style.setProperty("--ry", "0deg");
        }
      }
    },
    { passive: true }
  );

  const resetTilt = () => {
    glow.classList.remove("is-active");
    if (loginCard) {
      loginCard.style.setProperty("--rx", "0deg");
      loginCard.style.setProperty("--ry", "0deg");
    }
  };

  document.addEventListener("pointerleave", resetTilt);
  window.addEventListener("blur", resetTilt);
}

(async () => {
  initMouseEffect();

  const token = localStorage.getItem("token");
  if (token) {
    try {
      const res = await fetch("/api/me", { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) {
        window.location.href = "/admin/admin.html";
        return;
      }
    } catch {
      // ปล่อยให้เข้าหน้า login ต่อได้ถ้าเช็ก /api/me ไม่ผ่าน
    }
    localStorage.removeItem("token");
  }
  initGoogle();
})();