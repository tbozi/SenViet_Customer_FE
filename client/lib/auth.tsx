import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import axiosInstance from "@/lib/axiosInstance";

// ============================================================
// Types
// ============================================================
export interface AuthUser {
  userId: string | number;
  accountId: string | number;
  name: string;
  email: string;
  phone?: string;
  birthDate?: string;
  identityNumber?: string;
  cccd?: string;
  preferredHotel?: string;
  roomPreference?: string;
  dietaryPreference?: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  register: (name: string, email: string, password: string, phone?: string) => Promise<{ ok: boolean; error?: string }>;
  verifyRegistration: (email: string, otp: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;
  updateProfile: (data: Partial<AuthUser>) => Promise<{ ok: boolean; error?: string }>;
}

const SESSION_KEY = "senviet_session";
const TOKEN_KEY = "senviet_token";

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

// ============================================================
// Provider
// ============================================================
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => {
    try {
      const stored = typeof window !== "undefined" ? localStorage.getItem(SESSION_KEY) : null;
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState<string | null>(() => {
    return typeof window !== "undefined" ? localStorage.getItem(TOKEN_KEY) : null;
  });

  // Khôi phục session khi reload trang & tự động đồng bộ profile mới nhất
  useEffect(() => {
    try {
      const storedToken = localStorage.getItem(TOKEN_KEY);
      const storedUser = localStorage.getItem(SESSION_KEY);
      if (storedToken && storedUser) {
        const parsed = JSON.parse(storedUser);
        setToken(storedToken);
        setUser(parsed);

        // Đồng bộ dữ liệu profile mới nhất từ server
        axiosInstance
          .get("/customer/me/profile")
          .catch(() => axiosInstance.get("/users/me/profile"))
          .then((res) => {
            const profile = res?.data?.result;
            if (profile) {
              const updatedUser: AuthUser = {
                ...parsed,
                userId: profile.id || profile.userId || parsed.userId,
                name: profile.fullName || parsed.name,
                email: profile.email || parsed.email,
                phone: profile.phone || parsed.phone,
                birthDate: profile.dateOfBirth || parsed.birthDate || "",
                identityNumber: profile.cccd || parsed.identityNumber,
                cccd: profile.cccd || parsed.cccd,
              };
              persistSession(updatedUser, storedToken);
            }
          })
          .catch(() => {});
      }
    } catch {
      // bỏ qua nếu parse lỗi
    }
  }, []);

  const persistSession = (nextUser: AuthUser | null, nextToken: string | null) => {
    setUser(nextUser);
    setToken(nextToken);
    if (nextUser && nextToken) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(nextUser));
      localStorage.setItem(TOKEN_KEY, nextToken);
    } else {
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(TOKEN_KEY);
    }
  };

  // ============================================================
  // Login — gọi POST /auth/login
  // ============================================================
  const login: AuthContextValue["login"] = async (email, password) => {
    try {
      const res = await axiosInstance.post("/auth/login", { email, password });
      const data = res.data.result;

      const jwtToken: string = data.token;
      const loggedUser: AuthUser = {
        userId: data.id || 0,
        accountId: data.accountId || 0,
        name: data.fullName,
        email: data.email,
        phone: data.phone,
      };

      try {
        const profileRes = await axiosInstance.get("/customer/me/profile", {
          headers: { Authorization: `Bearer ${jwtToken}` },
        });
        const profile = profileRes.data.result;
        const fullUser: AuthUser = {
          userId: profile.id || profile.userId || data.id || 0,
          accountId: profile.accountId || data.accountId || 0,
          name: profile.fullName || data.fullName,
          email: profile.email || data.email,
          phone: profile.phone || data.phone,
          birthDate: profile.dateOfBirth || loggedUser.birthDate || "",
          identityNumber: profile.cccd,
          cccd: profile.cccd,
        };
        persistSession(fullUser, jwtToken);
      } catch (profileError: any) {
        persistSession(null, null);
        const profileCode = Number(profileError.response?.data?.code);
        if (
          profileError.response?.status === 403 ||
          profileCode === 2002 ||
          profileCode === 3004
        ) {
          return { ok: false, error: "not_customer" };
        }
        return { ok: false, error: "profile_unavailable" };
      }

      return { ok: true };
    } catch (err: any) {
      const code = err.response?.data?.code;
      const message = String(err.response?.data?.message || err.message || "");
      const normalized = message.toLowerCase();

      if (
        err.response?.status === 401 ||
        code === 3006 ||
        normalized.includes("credentials") ||
        normalized.includes("mật khẩu") ||
        normalized.includes("tài khoản") ||
        normalized.includes("password") ||
        normalized.includes("invalid")
      ) {
        return { ok: false, error: "invalid" };
      }
      return { ok: false, error: message || "invalid" };
    }
  };

  // ============================================================
  // Register — gọi POST /auth/register-request (gửi OTP)
  // ============================================================
  const register: AuthContextValue["register"] = async (name, email, password, phone) => {
    try {
      await axiosInstance.post("/auth/register-request", {
        fullName: name,
        email,
        password,
        phone,
      });
      return { ok: true };
    } catch (err: any) {
      const message = err.response?.data?.message || "";
      const errorCode = String(err.response?.data?.code || err.response?.data?.errorCode || "").toUpperCase();
      if (["EMAIL_EXISTED", "PHONE_EXISTED", "CCCD_EXISTED"].some((code) => errorCode.includes(code))) {
        return { ok: false, error: "account_exists" };
      }
      const normalizedMessage = message.toLowerCase();
      if (normalizedMessage.includes("email đã tồn tại") || normalizedMessage.includes("số điện thoại đã tồn tại") || normalizedMessage.includes("cccd đã tồn tại")) {
        return { ok: false, error: "account_exists" };
      }
      if (message.toLowerCase().includes("email")) return { ok: false, error: "exists" };
      if (message.toLowerCase().includes("điện thoại")) return { ok: false, error: "phone_exists" };
      return { ok: false, error: message || "Không thể tạo tài khoản" };
    }
  };

  // ============================================================
  // Verify OTP — gọi POST /auth/verify-otp
  // ============================================================
  const verifyRegistration: AuthContextValue["verifyRegistration"] = async (email, otp) => {
    try {
      await axiosInstance.post("/auth/verify-otp", { email, otp });
      return { ok: true };
    } catch (err: any) {
      const message = err.response?.data?.message || "";
      if (message.toLowerCase().includes("invalid") || message.toLowerCase().includes("không hợp lệ")) {
        return { ok: false, error: "invalid_code" };
      }
      if (message.toLowerCase().includes("expired") || message.toLowerCase().includes("hết hạn")) {
        return { ok: false, error: "expired" };
      }
      return { ok: false, error: message || "Không thể xác thực" };
    }
  };

  // ============================================================
  // Logout
  // ============================================================
  const logout = () => {
    persistSession(null, null);
    try {
      const keysToRemove = Object.keys(localStorage).filter(
        (k) =>
          k.startsWith('senviet_chat_session_') ||
          k.startsWith('senviet_cached_chat_messages_') ||
          k.startsWith('senviet_staff_chat_')
      );
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {}
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('senviet_auth_logout'));
    }
  };

  // ============================================================
  // Update Profile — gọi PUT /users/me/profile
  // ============================================================
  const updateProfile: AuthContextValue["updateProfile"] = async (data) => {
    try {
      const payload = {
        fullName: data.name,
        phone: data.phone,
        cccd: data.identityNumber,
        birthDate: data.birthDate,
      };
      let res;
      try {
        res = await axiosInstance.put("/customer/me/profile", payload);
      } catch (e: any) {
        if (e.response?.status === 404 || e.response?.data?.message?.includes("No static resource")) {
          res = await axiosInstance.put("/users/me/profile", payload);
        } else {
          throw e;
        }
      }
      const profile = res.data.result;
      const updated: AuthUser = {
        ...user!,
        name: profile?.fullName || data.name,
        phone: profile?.phone || data.phone,
        identityNumber: profile?.cccd || data.identityNumber || data.cccd,
        cccd: profile?.cccd || data.cccd || data.identityNumber,
        birthDate: data.birthDate || user?.birthDate || "",
      };
      persistSession(updated, token);
      return { ok: true };
    } catch (err: any) {
      const message = err.response?.data?.message || "Không thể cập nhật hồ sơ";
      return { ok: false, error: message };
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, login, register, verifyRegistration, logout, updateProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}
