export type Tone = "error" | "warn" | "info";
export type LoginNotice = { tone: Tone; title: string; text: string };

/** Mensajes que llegan por la URL (?motivo=…) cuando la app saca a alguien de su sesión. */
export const REASONS: Record<string, LoginNotice> = {
  desactivada: { tone: "warn", title: "Tu cuenta fue desactivada", text: "Se cerró tu sesión. Si crees que es un error, pide a un Super Admin que la reactive." },
  expirada: { tone: "info", title: "Tu sesión terminó", text: "Vuelve a entrar con tu correo y tu clave. Si te restablecieron la clave, usa la temporal que te dieron." },
};

export const SERVER_DOWN: LoginNotice = {
  tone: "error",
  title: "El servidor no está disponible",
  text: "No pudimos conectar con la base de datos. Intenta en unos minutos; si sigue, avisa al administrador.",
};
