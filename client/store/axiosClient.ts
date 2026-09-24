import axios from "axios";
import { API_BASE_URL } from "@/lib/serviceUrls";

const AI_BASE_URL = import.meta.env.VITE_AI_URL || "";

const axiosClient = axios.create({
  baseURL: API_BASE_URL,
  headers: { "Content-Type": "application/json" },
});

axiosClient.interceptors.request.use((config) => {
  if (config.url?.startsWith("/ai") || config.url?.startsWith("/api/admin-ai")) {
    config.baseURL = AI_BASE_URL;
  }
  const token = localStorage.getItem("senviet_token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export default axiosClient;
