const localApiUrl = import.meta.env.DEV ? "http://localhost:8081" : undefined;
const localSocketUrl = import.meta.env.DEV ? "http://localhost:8085" : undefined;

export const API_BASE_URL = import.meta.env.VITE_API_URL || localApiUrl || "";
export const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || localSocketUrl || "";

if (!API_BASE_URL && !import.meta.env.DEV) {
  console.error("[Customer API] Missing VITE_API_URL in the production environment.");
}

if (!SOCKET_URL && !import.meta.env.DEV) {
  console.error("[Customer Socket] Missing VITE_SOCKET_URL in the production environment.");
}
