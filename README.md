# SenViet Customer Frontend

Giao diện đặt phòng khách sạn trực tuyến và trợ lý AI lễ tân ảo cho **Hệ thống Quản lý Chuỗi Khách sạn Sen Việt Luxury**.

## Công nghệ chính
- **Framework:** React + TypeScript + Vite
- **State Management:** Redux Toolkit + React Query
- **UI:** Tailwind CSS + Radix UI / Lucide Icons
- **Realtime & AI:** Socket.IO Client, tích hợp chatbot SenViet AI & thanh toán PayOS VietQR

## Yêu cầu môi trường
- **Node.js:** `>= 18` (khuyên dùng Node 20+)
- **Package Manager:** `pnpm` (hoặc `npm`)

## Cấu hình biến môi trường
Sao chép `.env.example` thành `.env` và điền URL dịch vụ phù hợp:

```bash
cp .env.example .env
```

| Biến | Mô tả | Mặc định (local) |
|---|---|---|
| `VITE_API_URL` | Địa chỉ Backend Spring Boot | `http://localhost:8081` |
| `VITE_AI_URL` | Địa chỉ AI Service FastAPI | `http://localhost:8000` |
| `VITE_SOCKET_URL` | Địa chỉ Socket.IO server | `http://localhost:8085` |

## Cài đặt và chạy

```bash
# Cài đặt thư viện
pnpm install   # hoặc: npm install

# Chạy chế độ phát triển (dev)
pnpm dev       # hoặc: npm run dev

# Kiểm tra TypeScript
pnpm typecheck # hoặc: npm run typecheck

# Build production (client + server)
pnpm build     # hoặc: npm run build
```

## Triển khai (Deploy)
- **Vercel:** cấu hình SPA rewrite tại `vercel.json`, output directory `dist/spa`.
- **Docker:** sử dụng `Dockerfile` (multi-stage build với `pnpm-lock.yaml`).
