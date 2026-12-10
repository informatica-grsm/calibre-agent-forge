"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";

import { type LoginNotice, type Tone } from "./notices";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function describe(error: { status?: number; code?: string; message?: string }): LoginNotice {
  const code = error.code ?? "";
  const status = error.status ?? 0;
  if (code === "ACCOUNT_DISABLED")
    return { tone: "warn", title: "Tu cuenta está desactivada", text: "No puedes entrar mientras esté desactivada. Pide a un Super Admin que la reactive." };
  if (status === 429) return { tone: "warn", title: "Demasiados intentos", text: "Por seguridad bloqueamos los intentos un momento. Espera un minuto y vuelve a probar." };
  if (code === "INVALID_EMAIL") return { tone: "error", title: "Correo no válido", text: "Revisa que el correo esté bien escrito (por ejemplo, nombre@empresa.com)." };
  if (status === 401 || code === "INVALID_EMAIL_OR_PASSWORD")
    return { tone: "error", title: "Correo o clave incorrectos", text: "Revisa mayúsculas y que no tengas Bloq Mayús activado. Si olvidaste tu clave, pide a un Super Admin que la restablezca." };
  if (status === 403) return { tone: "warn", title: "Acceso denegado", text: error.message || "No tienes permiso para entrar." };
  if (status >= 500)
    return { tone: "error", title: "El servidor tuvo un problema", text: "No es culpa tuya: el servidor o la base de datos no respondieron. Intenta en unos minutos; si sigue, avisa al administrador." };
  if (status === 0)
    return { tone: "error", title: "Sin conexión con el servidor", text: "No pudimos comunicarnos con Calibre. Revisa tu conexión a internet o si el servidor está encendido." };
  return { tone: "error", title: "No pudimos iniciar sesión", text: error.message || `Error inesperado (${status}). Vuelve a intentarlo.` };
}

const TONE: Record<Tone, string> = { error: "var(--ruby)", warn: "var(--warn)", info: "var(--lume)" };

export function Notice({ n }: { n: LoginNotice }) {
  return (
    <div role={n.tone === "info" ? "status" : "alert"} className="rounded-lg border border-line bg-bg/60 p-3 text-sm" style={{ borderLeft: `3px solid ${TONE[n.tone]}` }}>
      <p className="font-medium text-ink">{n.title}</p>
      <p className="mt-0.5 text-ink-2">{n.text}</p>
    </div>
  );
}

export function LoginForm({ initial }: { initial?: LoginNotice | null }) {
  const router = useRouter();
  const [notice, setNotice] = useState<LoginNotice | null>(initial ?? null);
  const [fieldErr, setFieldErr] = useState<{ email?: string; password?: string }>({});
  const [pending, setPending] = useState(false);
  const [caps, setCaps] = useState(false);
  const [offline, setOffline] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") ?? "").trim();
    const password = String(f.get("password") ?? "");

    const errs: typeof fieldErr = {};
    if (!email) errs.email = "Escribe tu correo";
    else if (!EMAIL_RE.test(email)) errs.email = "El correo no tiene un formato válido";
    if (!password) errs.password = "Escribe tu clave";
    setFieldErr(errs);
    if (errs.email || errs.password) {
      setNotice(null);
      (errs.email ? emailRef : passRef).current?.focus();
      return;
    }
    if (!navigator.onLine) {
      setNotice(describe({ status: 0 }));
      return;
    }

    setPending(true);
    setNotice(null);
    try {
      const { error } = await authClient.signIn.email({ email, password });
      if (error) {
        setNotice(describe(error));
        if (error.status === 401) {
          passRef.current?.select();
          passRef.current?.focus();
        }
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      // fetch lanzó: red caída, servidor apagado o respuesta no válida.
      setNotice(describe({ status: 0 }));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {offline && <Notice n={{ tone: "warn", title: "Estás sin conexión", text: "Recupera internet para poder entrar." }} />}
      {notice && <Notice n={notice} />}
      <div>
        <label className="label" htmlFor="email">
          Correo
        </label>
        <input
          ref={emailRef}
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          className="field"
          aria-invalid={!!fieldErr.email}
          aria-describedby={fieldErr.email ? "email-err" : undefined}
          onInput={() => fieldErr.email && setFieldErr((x) => ({ ...x, email: undefined }))}
        />
        {fieldErr.email && (
          <p id="email-err" className="mt-1 text-xs text-ruby">
            {fieldErr.email}
          </p>
        )}
      </div>
      <div>
        <label className="label" htmlFor="password">
          Clave
        </label>
        <input
          ref={passRef}
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          className="field"
          aria-invalid={!!fieldErr.password}
          aria-describedby={[fieldErr.password && "password-err", caps && "caps-warn"].filter(Boolean).join(" ") || undefined}
          onKeyUp={(e) => setCaps(e.getModifierState("CapsLock"))}
          onInput={() => fieldErr.password && setFieldErr((x) => ({ ...x, password: undefined }))}
        />
        {fieldErr.password && (
          <p id="password-err" className="mt-1 text-xs text-ruby">
            {fieldErr.password}
          </p>
        )}
        {caps && (
          <p id="caps-warn" className="mt-1 text-xs text-warn">
            Bloq Mayús está activado
          </p>
        )}
      </div>
      <button type="submit" disabled={pending} className="btn btn-primary w-full justify-center">
        {pending ? "Verificando…" : "Entrar"}
      </button>
    </form>
  );
}
