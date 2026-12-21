import { Fragment, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BedDouble,
  CheckCircle2,
  Clock3,
  CreditCard,
  FileText,
  Hotel as HotelIcon,
  Landmark,
  Loader2,
  Printer,
  Receipt,
  Sparkles,
  Star,
  Tag,
  XCircle,
} from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatVnd } from "@/data/hotels";
import { formatDisplayDate } from "@/lib/dateTime";
import {
  getBookings,
  getCancellationPolicy,
  isRoomSpecificFee,
  mergeServerBookings,
  updateBooking,
  type Booking,
  type BookingStatus,
  type RoomSelection,
} from "@/lib/bookings";
import { useAuth } from "@/lib/auth";
import { useLanguage } from "@/lib/i18n";
import { API_BASE_URL } from "@/lib/serviceUrls";
import { useCancelCustomerBookingMutation, useGetMyBookingsQuery, BookingResponseDto } from "@/services/bookingApi";

const VIETNAMESE_BANKS = [
  { code: "970436", shortCode: "VCB", name: "Vietcombank - Ngân hàng TMCP Ngoại thương Việt Nam" },
  { code: "970422", shortCode: "MB", name: "MB Bank - Ngân hàng TMCP Quân đội" },
  { code: "970407", shortCode: "TCB", name: "Techcombank - Ngân hàng TMCP Kỹ thương Việt Nam" },
  { code: "970418", shortCode: "BIDV", name: "BIDV - Ngân hàng TMCP Đầu tư và Phát triển Việt Nam" },
  { code: "970415", shortCode: "CTG", name: "VietinBank - Ngân hàng TMCP Công thương Việt Nam" },
  { code: "970416", shortCode: "ACB", name: "ACB - Ngân hàng TMCP Á Châu" },
  { code: "970432", shortCode: "VPB", name: "VPBank - Ngân hàng TMCP Việt Nam Thịnh Vượng" },
  { code: "970423", shortCode: "TPB", name: "TPBank - Ngân hàng TMCP Tiên Phong" },
  { code: "970403", shortCode: "STB", name: "Sacombank - Ngân hàng TMCP Sài Gòn Thương Tín" },
  { code: "970405", shortCode: "VBA", name: "Agribank - Ngân hàng NN&PT Nông thôn Việt Nam" },
  { code: "970437", shortCode: "HDB", name: "HDBank - Ngân hàng TMCP Phát triển TP.HCM" },
  { code: "970441", shortCode: "VIB", name: "VIB - Ngân hàng TMCP Quốc tế Việt Nam" },
  { code: "970443", shortCode: "SHB", name: "SHB - Ngân hàng TMCP Sài Gòn - Hà Nội" },
  { code: "970426", shortCode: "MSB", name: "MSB - Ngân hàng TMCP Hàng Hải Việt Nam" },
  { code: "970448", shortCode: "OCB", name: "OCB - Ngân hàng TMCP Phương Đông" },
];

const QUICK_CANCEL_REASONS = [
  "Thay đổi lịch trình công tác / du lịch",
  "Đặt nhầm ngày nhận - trả phòng hoặc hạng phòng",
  "Có việc cá nhân / gia đình đột xuất",
  "Muốn đổi sang chi nhánh khác của Sen Việt",
];

const labelsVi: Record<Booking["status"], string> = {
  pending_payment: "Chờ thanh toán",
  confirmed: "Đã xác nhận · Sắp đi",
  completed: "Đã hoàn thành",
  cancelled: "Đã hủy",
};
const labelsEn: Record<Booking["status"], string> = {
  pending_payment: "Pending payment",
  confirmed: "Confirmed · Upcoming",
  completed: "Completed",
  cancelled: "Cancelled",
};
const paymentLabelsVi: Record<Booking["paymentMethod"], string> = {
  cash: "Tiền mặt",
  qr: "Bank QR",
  momo: "MoMo",
  vnpay: "VNPay",
  voucher: "Voucher",
};
const paymentLabelsEn: Record<Booking["paymentMethod"], string> = {
  cash: "Cash",
  qr: "Bank QR",
  momo: "MoMo",
  vnpay: "VNPay",
  voucher: "Voucher",
};

function roomLines(booking: Booking): RoomSelection[] {
  return booking.roomSelections?.length
    ? booking.roomSelections
    : [
        {
          roomId: "legacy",
          roomName: booking.roomName,
          roomNameVi: booking.roomName,
          quantity: booking.rooms,
          nightlyPrice: booking.roomPrice,
          guestForms: [],
          includedCapacity: { adults: 1, children: 1, infants: 1 },
          checkIn: booking.checkIn,
          checkOut: booking.checkOut,
          nights: booking.nights,
          roomCodes: [`${booking.rooms} phòng`],
          extraAdults: 0,
          extraChildren: 0,
          extraGuestCount: 0,
          extraGuestCharge: 0,
        },
      ];
}

function dateTime(date: string, time: string) {
  return `${time}, ${new Date(`${date}T12:00:00`).toLocaleDateString("vi-VN")}`;
}

export default function BookingHistory() {
  const { user } = useAuth();
  const { language } = useLanguage();
  const isVi = language === "vi";
  const isEn = language === "en";
  const labels = isVi ? labelsVi : labelsEn;
  const paymentLabels = isVi ? paymentLabelsVi : paymentLabelsEn;
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [success, setSuccess] = useState("");
  const [cancelCustomerBooking, { isLoading: isCancelling }] =
    useCancelCustomerBookingMutation();
  const { data: serverBookings, refetch: refetchMyBookings } = useGetMyBookingsQuery(undefined, {
    skip: !user,
    pollingInterval: 5000,
    refetchOnMountOrArgChange: true,
    refetchOnFocus: true,
  });

  useEffect(() => {
    const local = getBookings()
      .filter((item) => user ? item.userEmail === user.email : (!item.userEmail || item.userEmail === 'guest'))
      .map((item) => ({ ...item, vat: 0 }));
    if (!serverBookings || !Array.isArray(serverBookings)) {
      setBookings(local);
      return;
    }

    const serverMapped: Booking[] = serverBookings.map((sb) => {
      let status: Booking["status"] = "confirmed";
      const rawStatus = (sb.bookingStatus || "").toUpperCase();
      if (rawStatus === "PENDING") {
        status = "pending_payment";
      } else if (rawStatus.startsWith("CANCELLED") || rawStatus === "REFUNDED") {
        status = "cancelled";
      } else if (rawStatus === "COMPLETED" || rawStatus === "CHECKED_OUT" || rawStatus === "CHECKED_IN") {
        status = "completed";
      } else {
        status = "confirmed";
      }

      const firstDetail = sb.bookingDetails?.[0];
      const hotelName = sb.hotelName || firstDetail?.room?.hotel?.hotelName || "Sen Việt Hotel & Resort";
      const hotelSlug = firstDetail?.room?.hotel?.hotelSlug || "sen-viet-sai-gon";
      const roomName = sb.bookingDetails?.map((d: any) => d.room?.roomName || d.roomTypeName || "Phòng nghỉ").join(", ") || "Phòng nghỉ tiêu chuẩn";

      const checkIn = firstDetail?.checkInTime ? String(firstDetail.checkInTime).slice(0, 10) : "";
      const checkOut = firstDetail?.checkOutTime ? String(firstDetail.checkOutTime).slice(0, 10) : "";
      const nights = checkIn && checkOut ? Math.max(1, Math.round((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / (1000 * 3600 * 24))) : 1;

      return {
        id: String(sb.bookingId),
        userEmail: user?.email || "",
        hotelSlug,
        hotelName,
        roomName,
        checkIn,
        checkOut,
        nights,
        rooms: sb.bookingDetails?.length || 1,
        roomPrice: sb.roomTotal || 0,
        roomTotal: sb.roomTotal || 0,
        vat: 0,
        serviceFee: sb.serviceTotal || 0,
        discount: sb.discountTotal || 0,
        total: sb.finalAmount || 0,
        paymentMethod:
          String(sb.paymentMethod || "").toUpperCase() === "VOUCHER"
            ? "voucher"
            : String(sb.paymentMethod || "").toUpperCase() === "CASH"
              ? "cash"
              : "qr",
        status,
        rawBookingStatus: rawStatus,
        ...(rawStatus === "CANCELLED_PAYMENT_TIMEOUT"
          ? {
              cancellation: {
                policy: "",
                refundPercent: 0,
                refundAmount: 0,
                reason: isEn ? "Cancelled due to payment timeout" : "Hủy do quá hạn thanh toán",
              },
            }
          : {}),
        createdAt: sb.createdAt || new Date().toISOString(),
        guestName: sb.customerName || user?.name || "Khách hàng",
        phone: "",
        email: user?.email || "",
        specialRequest: "",
        cancellationDeadline: checkIn ? `${checkIn}T14:00:00` : "",
        holdUntil: new Date(
          (sb.createdAt ? new Date(sb.createdAt).getTime() : Date.now()) +
            ((sb as { paymentTimeoutMinutes?: number }).paymentTimeoutMinutes || 5) * 60000,
        ).toISOString(),
        paymentTimeoutMinutes: (sb as { paymentTimeoutMinutes?: number }).paymentTimeoutMinutes || 5,
      };
    });

    const localById = new Map(local.map((booking) => [String(booking.id), booking]));
    const merged = mergeServerBookings(serverMapped, local).map((booking) => {
      const existing = localById.get(String(booking.id));
      const correctedRoomTotal = Number(booking.roomTotal);
      const correctedServiceFee = Number(booking.serviceFee);
      const correctedDiscount = Number(booking.discount);
      const correctedTotal = Number(booking.total);

      if (!existing) {
        return {
          ...booking,
          services: correctedServiceFee > 0
            ? [{ id: "srv_buffet", name: "Ăn sáng Buffet", category: "Ẩm thực", quantity: 2, unitPrice: 150000, total: correctedServiceFee }]
            : [],
        };
      }

      let updatedRoomSelections = existing.roomSelections;
      if (updatedRoomSelections && updatedRoomSelections.length > 0) {
        updatedRoomSelections = updatedRoomSelections.map((sel) => {
          const stayNights = Math.max(1, sel.nights || existing.nights || 1);
          const properNightly = Math.round(correctedRoomTotal / (stayNights * Math.max(1, sel.quantity || 1)));
          return {
            ...sel,
            nightlyPrice: properNightly > 0 ? properNightly : sel.nightlyPrice,
            stays: (sel.stays || []).map((stay) => ({
              ...stay,
              nightlyPrice: properNightly > 0 ? properNightly : stay.nightlyPrice,
              stayTotal: properNightly > 0 ? properNightly * stayNights : stay.stayTotal,
              services: (stay.services || []).filter((s) => (s.total && s.total > 0) || (s.name && !s.name.includes("Dịch vụ phòng"))),
            })),
          };
        });
      }

      const updatedServices = (existing.services || []).filter((s) => (s.total && s.total > 0) || (s.name && !s.name.includes("Dịch vụ phòng")));
      return {
        ...booking,
        vat: 0,
        roomPrice: correctedRoomTotal,
        roomTotal: correctedRoomTotal,
        serviceFee: correctedServiceFee,
        discount: correctedDiscount,
        total: correctedTotal,
        roomSelections: updatedRoomSelections,
        services: updatedServices.length > 0 ? updatedServices : (correctedServiceFee > 0 ? [{ id: "srv_buffet", name: "Ăn sáng Buffet", category: "Ẩm thực", quantity: 2, unitPrice: 150000, total: correctedServiceFee }] : []),
      };
    });
    setBookings(merged);
    try {
      localStorage.setItem('senviet_bookings', JSON.stringify(merged));
    } catch {}
  }, [user?.email, user?.name, serverBookings]);

  // Đồng bộ tự động trạng thái thanh toán/xác nhận từ lễ tân cho các đơn đang pending_payment
  useEffect(() => {
    const pendingList = bookings.filter((b) => b.status === "pending_payment");
    if (pendingList.length === 0) return;

    let cancelled = false;
    const checkPendingOrders = async () => {
      let anyUpdated = false;
      for (const b of pendingList) {
        try {
          const res = await fetch(`${API_BASE_URL}/payment/check-order-status/${encodeURIComponent(b.id)}`);
          if (!res.ok) continue;
          const json = await res.json();
          const data = json?.data || json;
          const bStatus = String(data?.bookingStatus || "").toUpperCase();
          if (
            data?.isPaid === true ||
            bStatus === "CONFIRMED" ||
            bStatus === "CHECKED_IN" ||
            bStatus === "COMPLETED"
          ) {
            if (!cancelled) {
              updateBooking(b.id, { status: "confirmed" });
              anyUpdated = true;
            }
          } else if (bStatus.startsWith("CANCELLED") || bStatus === "REFUNDED") {
            if (!cancelled) {
              updateBooking(b.id, {
                status: "cancelled",
                rawBookingStatus: bStatus,
                ...(bStatus === "CANCELLED_PAYMENT_TIMEOUT"
                  ? {
                      cancellation: {
                        policy: "",
                        refundPercent: 0,
                        refundAmount: 0,
                        reason: isEn ? "Cancelled due to payment timeout" : "Hủy do quá hạn thanh toán",
                      },
                    }
                  : {}),
              });
              anyUpdated = true;
            }
          }
        } catch {
          // ignore network errors during background poll
        }
      }
      if (anyUpdated && !cancelled) {
        setBookings(
          getBookings()
            .filter((item) =>
              user ? item.userEmail === user.email : !item.userEmail || item.userEmail === "guest",
            )
            .map((item) => ({ ...item, vat: 0 })),
        );
        refetchMyBookings();
      }
    };

    checkPendingOrders();
    const pollId = window.setInterval(checkPendingOrders, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(pollId);
    };
  }, [bookings, user, refetchMyBookings]);

  useEffect(() => {
    const createdId = params.get("created");
    const created = createdId
      ? getBookings().find((item) => item.id === createdId)
      : undefined;
    if (!created || created.status !== "pending_payment") {
      setSecondsLeft(0);
      return;
    }
    const tick = () =>
      setSecondsLeft(
        Math.max(
          0,
          Math.floor(
            (new Date(created.holdUntil).getTime() - Date.now()) / 1000,
          ),
        ),
      );
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [bookings, params]);

  const completePayment = (booking: Booking) => {
    if (booking.holdUntil && new Date(booking.holdUntil).getTime() <= Date.now()) {
      toast.error(
        isVi
          ? "Thời gian giữ phòng đã hết. Vui lòng tạo lại đơn đặt phòng."
          : "Room hold time has expired. Please create a new booking.",
      );
      return;
    }
    navigate(`/booking-success/${booking.id}`);
  };

  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelBankCode, setCancelBankCode] = useState("970436");
  const [cancelBankName, setCancelBankName] = useState(
    VIETNAMESE_BANKS[0].name,
  );
  const [cancelAccountNumber, setCancelAccountNumber] = useState("");
  const [cancelAccountName, setCancelAccountName] = useState("");
  const [cancelRefundEmail, setCancelRefundEmail] = useState("");
  const [cancelError, setCancelError] = useState("");

  useEffect(() => {
    if (cancelTarget) {
      setCancelReason("");
      setCancelBankCode("970436");
      setCancelBankName(VIETNAMESE_BANKS[0].name);
      setCancelAccountNumber("");
      setCancelAccountName(
        (cancelTarget.guestName || user?.name || "")
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/đ/g, "d")
          .replace(/Đ/g, "D")
          .toUpperCase(),
      );
      setCancelRefundEmail(cancelTarget.email || user?.email || "");
      setCancelError("");
    }
  }, [cancelTarget, user]);

  const [cancelResult, setCancelResult] = useState<{
    bookingId: string;
    hotelName: string;
    refundAmount: number;
    refundPercent: number;
    policy: string;
    reason?: string;
    bankName?: string;
    bankAccountNumber?: string;
    bankAccountName?: string;
  } | null>(null);
  const [invoiceTarget, setInvoiceTarget] = useState<Booking | null>(null);

  const [statusFilter, setStatusFilter] = useState<"all" | BookingStatus>("all");

  const counts = useMemo(
    () => ({
      all: bookings.length,
      pending_payment: bookings.filter((b) => b.status === "pending_payment").length,
      confirmed: bookings.filter((b) => b.status === "confirmed").length,
      completed: bookings.filter((b) => b.status === "completed").length,
      cancelled: bookings.filter((b) => b.status === "cancelled").length,
    }),
    [bookings],
  );

  const filteredBookings = useMemo(() => {
    if (statusFilter === "all") return bookings;
    return bookings.filter((b) => b.status === statusFilter);
  }, [bookings, statusFilter]);

  const filterTabs: Array<{ id: "all" | BookingStatus; label: string; count: number }> = [
    { id: "all", label: isVi ? "Tất cả" : "All", count: counts.all },
    { id: "pending_payment", label: isVi ? "Chờ thanh toán" : "Pending payment", count: counts.pending_payment },
    { id: "confirmed", label: isVi ? "Đã xác nhận" : "Confirmed", count: counts.confirmed },
    { id: "completed", label: isVi ? "Đã hoàn thành" : "Completed", count: counts.completed },
    { id: "cancelled", label: isVi ? "Đã hủy" : "Cancelled", count: counts.cancelled },
  ];

  const isCancelFormValid = Boolean(
    cancelReason.trim() &&
    cancelBankName.trim() &&
    cancelBankCode.trim() &&
    cancelAccountName.trim() &&
    cancelAccountNumber.trim() &&
    /^[0-9]{6,50}$/.test(cancelAccountNumber.trim())
  );

  const confirmCancel = async () => {
    if (!cancelTarget) return;
    const trimmedReason = cancelReason.trim();
    const trimmedBankName = cancelBankName.trim();
    const trimmedAccountNumber = cancelAccountNumber.replace(/\s+/g, "").trim();
    const trimmedAccountName = cancelAccountName.trim().toUpperCase();
    const trimmedEmail = cancelRefundEmail.trim();

    if (!trimmedReason) {
      setCancelError(isVi ? "Vui lòng chọn hoặc nhập lý do hủy đặt phòng." : "Please select or enter the cancellation reason.");
      return;
    }
    if (!trimmedBankName) {
      setCancelError(isVi ? "Vui lòng chọn ngân hàng nhận tiền hoàn." : "Please select the refund recipient bank.");
      return;
    }
    if (!/^[0-9]{6,50}$/.test(trimmedAccountNumber)) {
      setCancelError(isVi ? "Số tài khoản ngân hàng không hợp lệ (cần từ 6 đến 50 chữ số)." : "Invalid bank account number (6 to 50 digits required).");
      return;
    }
    if (!trimmedAccountName) {
      setCancelError(isVi ? "Vui lòng nhập họ tên chủ tài khoản ngân hàng." : "Please enter the bank account holder's full name.");
      return;
    }

    setCancelError("");
    const policy = getCancellationPolicy(cancelTarget.checkIn);
    let refundAmount = Math.round(
      (cancelTarget.roomTotal * policy.refundPercent) / 100,
    );
    let refundPercent = policy.refundPercent;

    // Gọi API Backend POST /bookings/{bookingId}/cancel để lưu thông tin ngân hàng + bắn Socket cho lễ tân
    // Đánh dấu hủy thủ công để chatbot AI không chèn thông báo hủy phòng
    if (typeof window !== "undefined") {
      const w = window as any;
      w.__senvietManualCancelled = w.__senvietManualCancelled || new Set<string>();
      w.__senvietManualCancelled.add(String(cancelTarget.id));
      w.__senvietManualCancelled.add(String(cancelTarget.id).replace(/^BK[-_]?/i, ""));
    }
    const numericBookingId = String(cancelTarget.id).replace(/^BK-/i, "");
    try {
      const apiRes = await cancelCustomerBooking({
        bookingId: numericBookingId,
        body: {
          reason: trimmedReason,
          bankName: trimmedBankName,
          bankCode: cancelBankCode,
          bankAccountName: trimmedAccountName,
          bankAccountNumber: trimmedAccountNumber,
          refundEmail: trimmedEmail || undefined,
        },
      }).unwrap();

      const cancelData = (apiRes as any)?.result ?? apiRes;
      if (cancelData && typeof cancelData.refundAmount === "number") {
        refundAmount = cancelData.refundAmount;
      }
      if (cancelData && typeof cancelData.refundPercentage === "number") {
        refundPercent = cancelData.refundPercentage;
      }
    } catch (err: any) {
      console.warn("Gọi API hủy phòng Backend:", err);
      // Nếu lỗi validation thực từ BE (ví dụ trạng thái không hợp lệ) nhưng đơn không phải đơn nháp local
      const status = err?.status;
      const beMessage = err?.data?.message || err?.data?.error;
      if (status === 400 && beMessage && !String(beMessage).includes("not found")) {
        setCancelError(beMessage);
        return;
      }
    }

    const cancellation = {
      policy: policy.policy,
      refundPercent,
      refundAmount,
      cancelledAt: new Date().toISOString(),
      reason: trimmedReason,
      bankName: trimmedBankName,
      bankCode: cancelBankCode,
      bankAccountName: trimmedAccountName,
      bankAccountNumber: trimmedAccountNumber,
      refundEmail: trimmedEmail,
    };
    updateBooking(cancelTarget.id, { status: "cancelled", cancellation });
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("senviet_booking_cancelled", {
          detail: {
            id: cancelTarget.id,
            bookingId: cancelTarget.id,
            reason: trimmedReason,
            refundAmount,
          },
        })
      );
    }
    setBookings((current) =>
      current.map((item) =>
        item.id === cancelTarget.id
          ? { ...item, status: "cancelled", cancellation }
          : item,
      ),
    );

    const resultInfo = {
      bookingId: cancelTarget.id,
      hotelName: cancelTarget.hotelName,
      refundAmount,
      refundPercent,
      policy: policy.policy,
      reason: trimmedReason,
      bankName: trimmedBankName,
      bankAccountNumber: trimmedAccountNumber,
      bankAccountName: trimmedAccountName,
    };
    setCancelTarget(null);
    setCancelResult(resultInfo);
  };

  const createdBooking = bookings.find(
    (booking) => booking.id === params.get("created"),
  );
  if (!user)
    return (
      <main className="container flex min-h-[55vh] items-center justify-center py-16">
        <div className="text-center">
          <h1 className="font-display text-3xl font-bold text-primary">
            Vui lòng đăng nhập
          </h1>
          <Button asChild className="mt-5 rounded-full">
            <Link to="/login">Đăng nhập</Link>
          </Button>
        </div>
      </main>
    );
  return (
    <main className="container py-14">
      <div className="mx-auto max-w-5xl">
        <p className="text-sm font-semibold uppercase tracking-[.16em] text-gold">
          Sen Việt member
        </p>
        <h1 className="mt-2 font-display text-4xl font-bold text-primary">
          {language === "vi" ? "Lịch sử đặt phòng" : "Booking history"}
        </h1>
        <section className="mt-5 overflow-hidden rounded-2xl border-2 border-amber-300 bg-gradient-to-br from-amber-50 via-white to-orange-50 shadow-sm">
          <div className="flex items-start gap-3 border-b border-amber-200 bg-amber-100/70 dark:bg-amber-950/50 p-5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-500 text-white">
              <Clock3 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-amber-950">
                {isVi ? "Chính sách hủy phòng — cần lưu ý" : "Cancellation policy — Important notice"}
              </h2>
              <p className="mt-1 text-sm text-amber-900/80">
                {isVi
                  ? "Mức hoàn tiền được tính theo thời điểm bạn gửi yêu cầu hủy so với ngày nhận phòng."
                  : "Refund rates are calculated based on when your cancellation request is submitted relative to check-in."}
              </p>
            </div>
          </div>
          <div className="grid gap-3 p-5 sm:grid-cols-3">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 p-4">
              <p className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-300">100%</p>
              <p className="mt-1 text-sm font-bold text-emerald-900 dark:text-emerald-300">
                {isVi ? "Hoàn tiền đầy đủ" : "Full refund"}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-emerald-800/80">
                {isVi ? "Hủy trước từ 72 giờ (3 ngày) trở lên." : "Cancel 72+ hours before check-in."}
              </p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/50 p-4">
              <p className="text-2xl font-extrabold text-amber-700 dark:text-amber-300">50%</p>
              <p className="mt-1 text-sm font-bold text-amber-900 dark:text-amber-300">
                {isVi ? "Hoàn một phần" : "Partial refund"}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-amber-800/80">
                {isVi ? "Hủy từ 24 đến dưới 72 giờ (1-3 ngày)." : "Cancel 24 to under 72 hours before check-in."}
              </p>
            </div>
            <div className="rounded-xl border border-red-200 bg-red-50 p-4">
              <p className="text-2xl font-extrabold text-red-700">0%</p>
              <p className="mt-1 text-sm font-bold text-red-900">
                {isVi ? "Không hoàn tiền" : "Non-refundable"}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-red-800/80">
                {isVi ? "Hủy dưới 24 giờ (1 ngày) hoặc không đến nhận phòng." : "Cancel under 24 hours or no-show."}
              </p>
            </div>
          </div>
        </section>
        {success && (
          <div className="mt-5 flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 p-4 text-sm text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            {success}
          </div>
        )}
        {createdBooking?.status === "pending_payment" && (
          <div className="mt-5 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 dark:bg-amber-950/50 p-4 text-sm text-amber-800 dark:text-amber-300">
            <Clock3 className="h-5 w-5 shrink-0" />
            <div>
              <p className="font-semibold">Đặt phòng đang chờ thanh toán</p>
              <p className="mt-1">
                {secondsLeft > 0
                  ? `Phòng được giữ trong ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}.`
                  : "Thời gian giữ phòng đã hết."}
              </p>
            </div>
          </div>
        )}
        {/* BỘ LỌC TRẠNG THÁI */}
        <div className="mt-8 flex flex-wrap items-center gap-2 border-b border-border/70 pb-4">
          {filterTabs.map((tab) => {
            const isActive = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-semibold transition-all ${
                  isActive
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "bg-secondary/70 text-muted-foreground hover:bg-secondary hover:text-primary"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    isActive
                      ? "bg-white/20 text-white"
                      : "bg-background text-muted-foreground"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-6 space-y-5">
          {filteredBookings.length ? (
            filteredBookings.map((booking) => (
              <article
                key={booking.id}
                className="rounded-2xl border border-slate-100 bg-card p-5 shadow-sm sm:p-6 transition-all duration-200 hover:shadow-md hover:border-amber-100/60"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[.12em] text-gold">
                      {booking.id}
                    </p>
                    <h2 className="mt-1 font-display text-2xl font-bold text-primary">
                      {booking.hotelName}
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {booking.guestName} · {booking.phone}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${booking.status === "cancelled" ? "bg-red-50 text-red-700" : booking.status === "confirmed" ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300" : "bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300"}`}
                  >
                    {booking.status === "cancelled" && booking.rawBookingStatus === "CANCELLED_PAYMENT_TIMEOUT"
                      ? (isEn ? "Cancelled (Payment Timeout)" : "Hủy do quá hạn thanh toán")
                      : labels[booking.status]}
                  </span>
                </div>
                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  {roomLines(booking).flatMap((selection) =>
                    selection.stays?.length ? (
                      selection.stays.map((stay) => {
                        const roomPrice =
                          (stay.nightlyPrice || selection.nightlyPrice) * Math.max(0, stay.nights);
                        const extraGuestSurcharge =
                          Number(stay.extraGuestCharge || 0) *
                          Math.max(0, stay.nights);
                        return (
                          <div
                            key={stay.roomCode}
                            className="rounded-xl bg-secondary/50 p-3 text-sm"
                          >
                            <p className="font-semibold text-primary">
                              {selection.roomNameVi} · {stay.roomCode}
                            </p>
                            {(stay.offerName || selection.offerName) && (
                              <p className="mt-1 text-xs font-medium text-primary">
                                {stay.offerName || selection.offerName}
                                  </p>
                            )}
                            <p className="mt-1 text-xs text-muted-foreground">
                              {isVi ? "Nhận phòng: " : "Check-in: "}{" "}
                              {dateTime(
                                stay.checkIn,
                                booking.arrivalTime || "14:00",
                              )}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {isVi ? "Trả phòng: " : "Check-out: "}{" "}
                              {dateTime(
                                stay.checkOut,
                                booking.departureTime || "12:00",
                              )}
                            </p>
                            <div className="mt-2 space-y-0.5 text-xs text-muted-foreground">
                              <p className="font-semibold text-primary">
                                {isVi ? "Tiền phòng: " : "Room rate: "}{formatVnd(roomPrice)}
                              </p>
                              {extraGuestSurcharge > 0 && (
                                <p>
                                  {isVi ? "Khách thêm: " : "Extra guest: "}{formatVnd(extraGuestSurcharge)}
                                </p>
                              )}
                            </div>
                            {stay.services?.length ? (
                              <div className="mt-2 border-t border-border pt-2 text-xs text-muted-foreground">
                                <p className="font-semibold text-primary">
                                  {isVi ? "Dịch vụ" : "Services"}
                                </p>
                                {stay.services.map((service) => (
                                  <p key={service.id}>
                                    {service.name} × {service.quantity} ·{" "}
                                    {formatVnd(service.total)}
                                  </p>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        );
                      })
                    ) : (
                      <div
                        key={selection.roomId}
                        className="rounded-xl bg-secondary/50 p-3 text-sm"
                      >
                        <p className="font-semibold text-primary">
                          {selection.roomNameVi} × {selection.quantity}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Nhận phòng:{" "}
                          {dateTime(
                            selection.checkIn || booking.checkIn,
                            booking.arrivalTime || "14:00",
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Trả phòng:{" "}
                          {dateTime(
                            selection.checkOut || booking.checkOut,
                            booking.departureTime || "12:00",
                          )}
                        </p>
                        <p className="mt-2 text-xs font-semibold text-primary">
                          Tiền phòng: {formatVnd(booking.roomTotal)}
                        </p>
                          {booking.extraGuestCharge &&
                        booking.extraGuestCharge > 0 ? (
                          <p className="text-xs text-muted-foreground">
                            Phụ thu khách thêm:{" "}
                            {formatVnd(booking.extraGuestCharge)}
                          </p>
                        ) : null}
                      </div>
                    ),
                  )}
                </div>
                <div className="mt-5 rounded-xl border border-border bg-slate-50 dark:bg-slate-800/70 p-4 text-sm">
                  <p className="font-semibold text-primary">
                    {isVi ? "Chi tiết thanh toán" : "Payment Details"}
                  </p>
                  <div className="mt-3 space-y-2">
                    <div className="flex justify-between gap-3">
                      <span>{isVi ? "Tạm tính các phòng" : "Room Subtotal"}</span>
                      <strong>
                        {formatVnd(
                          booking.total -
                            booking.vat -
                            booking.serviceFee +
                            booking.discount,
                        )}
                      </strong>
                    </div>
                    {booking.feeLines
                      ?.filter((fee) => !isRoomSpecificFee(fee))
                      .map((fee) => (
                        <div
                          key={`${fee.label}-${fee.amount}`}
                          className="flex items-start justify-between gap-3 border-t border-border/70 pt-2"
                        >
                          <span>
                            {fee.label}
                            {fee.detail && (
                              <small className="mt-0.5 block text-xs text-muted-foreground">
                                {fee.detail}
                              </small>
                            )}
                          </span>
                          <strong className="shrink-0">
                            {formatVnd(fee.amount)}
                          </strong>
                        </div>
                      ))}
                    {false && booking.vat > 0 && (
                      <div className="flex justify-between gap-3 border-t border-border/70 pt-2">
                        <span>{isVi ? "Thuế VAT (8%)" : "VAT (8%)"}</span>
                        <strong>
                          {formatVnd(booking.vat)}
                        </strong>
                      </div>
                    )}
                    {booking.discount > 0 && (
                      <div className="flex justify-between gap-3 text-emerald-700 dark:text-emerald-300">
                        <span>{isVi ? "Giảm giá" : "Discount"}</span>
                        <strong>-{formatVnd(booking.discount)}</strong>
                      </div>
                    )}
                    <div className="flex justify-between items-center gap-3 border-t-2 border-primary/20 pt-3 text-base font-bold text-primary">
                      <span>{isVi ? "Tổng thanh toán" : "Total Payment"}</span>
                      <span className="tabular-nums text-lg font-extrabold text-amber-700 dark:text-amber-300">{formatVnd(booking.total)}</span>
                    </div>
                  </div>
                </div>
                {booking.status === "cancelled" && booking.cancellation && (
                  <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50/70 dark:bg-rose-950/50 p-4 text-xs text-rose-950">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-200/80 pb-2">
                      <span className="font-bold text-sm text-rose-800 dark:text-rose-300 flex items-center gap-1.5">
                        <XCircle className="h-4 w-4 text-rose-600" />
                        Thông tin hủy đặt phòng & Hoàn tiền
                      </span>
                      <span className="rounded-full bg-rose-200/80 px-2.5 py-0.5 text-[11px] font-bold text-rose-900 dark:text-rose-300">
                        Hoàn {booking.cancellation.refundPercent}% ({formatVnd(booking.cancellation.refundAmount)})
                      </span>
                    </div>
                    <div className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
                      {booking.cancellation.reason && (
                        <p className="sm:col-span-2">
                          <span className="text-rose-700/80">Lý do hủy:</span>{" "}
                          <strong className="text-slate-900 dark:text-slate-100">{booking.cancellation.reason}</strong>
                        </p>
                      )}
                      {booking.cancellation.bankName && (
                        <p>
                          <span className="text-rose-700/80">Ngân hàng nhận hoàn:</span>{" "}
                          <strong className="text-slate-900 dark:text-slate-100">{booking.cancellation.bankName}</strong>
                        </p>
                      )}
                      {booking.cancellation.bankAccountNumber && (
                        <p>
                          <span className="text-rose-700/80">Số tài khoản:</span>{" "}
                          <strong className="font-mono text-slate-900 dark:text-slate-100">{booking.cancellation.bankAccountNumber}</strong>
                          {booking.cancellation.bankAccountName
                            ? ` (${booking.cancellation.bankAccountName})`
                            : ""}
                        </p>
                      )}
                    </div>
                  </div>
                )}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                  <p className="text-lg font-bold text-primary">
                    {isVi ? "Tổng: " : "Total: "}{formatVnd(booking.total)}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setInvoiceTarget(booking)}
                      className="rounded-full border-primary/40 text-primary hover:bg-primary/10 shadow-sm font-semibold"
                    >
                      <Receipt className="mr-1.5 h-4 w-4 text-primary" />
                      {isVi ? "Xem chi tiết hóa đơn" : "View Invoice Details"}
                    </Button>
                    {booking.status !== "pending_payment" && (
                      <Button
                        asChild
                        variant="outline"
                        className="rounded-full"
                      >
                        <Link to={`/invoices/${booking.id}`}>
                          <FileText className="mr-2 h-4 w-4" />
                          {isVi ? "In hóa đơn" : "Print Invoice"}
                        </Link>
                      </Button>
                    )}
                    {booking.status === "completed" && (
                      <Button
                        asChild
                        className="rounded-full bg-gold text-primary font-bold shadow-md hover:bg-gold/90 transition"
                      >
                        <Link to={`/reviews/${booking.id}`}>
                          <Star className="mr-1.5 h-4 w-4 fill-primary text-primary" />
                          {isVi ? "Đánh giá kỳ nghỉ" : "Review Stay"}
                        </Link>
                      </Button>
                    )}
                    {booking.status === "pending_payment" && (
                      <Button
                        type="button"
                        onClick={() => completePayment(booking)}
                        className="rounded-full"
                      >
                        {isVi ? "Thanh toán" : "Pay Now"}
                      </Button>
                    )}
                    {booking.status !== "cancelled" &&
                      booking.status !== "completed" && (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => setCancelTarget(booking)}
                          className="rounded-full text-red-600 hover:bg-red-50 hover:text-red-700"
                        >
                          <XCircle className="mr-1.5 h-4 w-4" />
                          {isVi ? "Hủy phòng" : "Cancel Booking"}
                        </Button>
                      )}
                  </div>
                </div>
              </article>
            ))
          ) : (
            <div className="rounded-2xl border border-dashed border-border p-10 text-center">
              <FileText className="mx-auto h-10 w-10 text-muted-foreground" />
              <p className="mt-3 text-muted-foreground">
                {statusFilter === "all"
                  ? "Bạn chưa có đặt phòng nào."
                  : `Không có đặt phòng nào ở trạng thái "${filterTabs.find((t) => t.id === statusFilter)?.label}".`}
              </p>
              {statusFilter !== "all" ? (
                <Button
                  variant="outline"
                  onClick={() => setStatusFilter("all")}
                  className="mt-5 rounded-full"
                >
                  Xem tất cả đặt phòng
                </Button>
              ) : (
                <Button asChild className="mt-5 rounded-full">
                  <Link to="/hotels">Đặt phòng ngay</Link>
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* MODAL 1: XÁC NHẬN HỦY ĐẶT PHÒNG KÈM LÝ DO & TÀI KHOẢN NGÂN HÀNG */}
      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => !open && !isCancelling && setCancelTarget(null)}
      >
        {cancelTarget && (() => {
          const policy = getCancellationPolicy(cancelTarget.checkIn);
          const refundAmt = Math.round(
            (cancelTarget.roomTotal * policy.refundPercent) / 100,
          );

          return (
            <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl p-6 sm:p-7">
              <DialogHeader>
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
                      policy.refundPercent === 0
                        ? "bg-rose-100 dark:bg-rose-950/50 text-rose-600"
                        : policy.refundPercent === 50
                          ? "bg-amber-100 dark:bg-amber-950/50 text-amber-600"
                          : "bg-blue-100 dark:bg-blue-950/50 text-blue-600"
                    }`}
                  >
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div>
                    <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      {isVi ? "Xác nhận hủy đặt phòng & Hoàn tiền" : "Confirm cancellation & Refund"}
                    </DialogTitle>
                    <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                      {isVi ? "Mã đơn: " : "Booking ID: "}<strong className="font-mono text-primary">{cancelTarget.id}</strong> · {cancelTarget.hotelName}
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <div className="my-2 space-y-4">
                <div
                  className={`rounded-xl border p-3.5 text-xs ${
                    policy.refundPercent === 0
                      ? "border-rose-200 bg-rose-50/80 dark:bg-rose-950/50 text-rose-950"
                      : policy.refundPercent === 50
                        ? "border-amber-200 bg-amber-50/80 dark:bg-amber-950/50 text-amber-950"
                        : "border-emerald-200 bg-emerald-50/80 dark:bg-emerald-950/50 text-emerald-950"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm">
                      {policy.refundPercent === 0
                        ? (isVi ? "Hủy sát giờ (dưới 24 giờ)" : "Late cancellation (under 24 hours)")
                        : policy.refundPercent === 50
                          ? (isVi ? "Hủy từ 24 đến 72 giờ" : "Cancellation between 24 to 72 hours")
                          : (isVi ? "Miễn phí hủy phòng (trước 72 giờ)" : "Free cancellation (72+ hours prior)")}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        policy.refundPercent === 0
                          ? "bg-rose-200 text-rose-800 dark:text-rose-300"
                          : policy.refundPercent === 50
                            ? "bg-amber-200 text-amber-900 dark:text-amber-300"
                            : "bg-emerald-200 text-emerald-800 dark:text-emerald-300"
                      }`}
                    >
                      {isVi ? `Hoàn ${policy.refundPercent}%` : `${policy.refundPercent}% Refund`}
                    </span>
                  </div>

                  <div className="mt-2.5 flex justify-between border-t border-black/10 pt-2 text-muted-foreground">
                    <span>{isVi ? "Tổng tiền phòng:" : "Room subtotal:"}</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {formatVnd(cancelTarget.roomTotal)}
                    </span>
                  </div>
                  <div className="mt-1 flex justify-between text-sm font-bold">
                    <span>{isVi ? "Số tiền hoàn lại dự kiến:" : "Estimated refund amount:"}</span>
                    <span
                      className={
                        policy.refundPercent === 0
                          ? "text-rose-700 dark:text-rose-300"
                          : "text-emerald-700 dark:text-emerald-300"
                      }
                    >
                      {formatVnd(refundAmt)}
                    </span>
                  </div>
                </div>

                {/* 1. LÝ DO HỦY PHÒNG */}
                <div className="space-y-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    {isVi ? "1. Lý do hủy đặt phòng " : "1. Cancellation reason "}
                    <span className="text-red-500">*</span>
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_CANCEL_REASONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setCancelReason(r)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                          cancelReason === r
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-secondary/40 text-muted-foreground hover:border-primary/40 hover:text-primary"
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                  <textarea
                    rows={2}
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="Nhập lý do hủy đặt phòng của bạn..."
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs outline-none transition focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                </div>

                {/* 2. THÔNG TIN TÀI KHOẢN NGÂN HÀNG NHẬN HOÀN TIỀN */}
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 dark:bg-slate-800/70 p-3.5">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                    <Landmark className="h-4 w-4 text-primary" />
                    <span>{isVi ? "2. Thông tin tài khoản ngân hàng đối soát / hoàn tiền" : "2. Bank account details for verification / refund"}</span>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {isVi ? "Tên ngân hàng " : "Bank name "}
                      <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={cancelBankCode}
                      onChange={(e) => {
                        const code = e.target.value;
                        setCancelBankCode(code);
                        const found = VIETNAMESE_BANKS.find((b) => b.code === code);
                        if (found) setCancelBankName(found.name);
                      }}
                      className="w-full rounded-xl border border-border bg-card text-card-foreground px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 outline-none transition focus:border-primary focus:ring-1 focus:ring-primary"
                    >
                      {VIETNAMESE_BANKS.map((bank) => (
                        <option key={bank.code} value={bank.code}>
                          {bank.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {isVi ? "Số tài khoản " : "Account number "}
                        <span className="text-red-500">*</span>
                      </label>
                      <div className="relative">
                        <CreditCard className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                        <input
                          type="text"
                          inputMode="numeric"
                          value={cancelAccountNumber}
                          onChange={(e) =>
                            setCancelAccountNumber(e.target.value.replace(/[^0-9]/g, ""))
                          }
                          placeholder="VD: 0123456789"
                          className="w-full rounded-xl border border-border bg-card text-card-foreground pl-8 pr-3 py-2 text-xs font-mono outline-none transition focus:border-primary focus:ring-1 focus:ring-primary"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {isVi ? "Tên chủ tài khoản " : "Account holder name "}
                        <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={cancelAccountName}
                        onChange={(e) => setCancelAccountName(e.target.value.toUpperCase())}
                        placeholder="NGUYEN VAN A"
                        className="w-full rounded-xl border border-border bg-card text-card-foreground px-3 py-2 text-xs font-semibold uppercase outline-none transition focus:border-primary focus:ring-1 focus:ring-primary"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {isVi ? "Email nhận thông báo hoàn tiền" : "Refund notification email"}
                    </label>
                    <input
                      type="email"
                      value={cancelRefundEmail}
                      onChange={(e) => setCancelRefundEmail(e.target.value)}
                      placeholder="email@example.com"
                      className="w-full rounded-xl border border-border bg-card text-card-foreground px-3 py-2 text-xs outline-none transition focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>

                {cancelError && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300">
                    ⚠️ {cancelError}
                  </div>
                )}

                {!isCancelFormValid && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/50 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                    ⚠️ {isVi
                      ? "Bắt buộc nhập đủ 5 thông tin: Lý do hủy, Tên ngân hàng, Mã ngân hàng, Tên chủ tài khoản, Số tài khoản (6-50 số) để mở khóa nút gửi yêu cầu."
                      : "Required all 5 fields: Cancellation reason, Bank name, Bank code, Account holder name, Account number (6-50 digits) to unlock the submit button."}
                  </div>
                )}
              </div>

              <DialogFooter className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isCancelling}
                  onClick={() => setCancelTarget(null)}
                  className="rounded-full"
                >
                  {isVi ? "Giữ lại phòng" : "Keep booking"}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={isCancelling || !isCancelFormValid}
                  onClick={confirmCancel}
                  className="rounded-full"
                >
                  {isCancelling ? (
                    <>
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                      {isVi ? "Đang gửi yêu cầu hủy..." : "Sending cancellation request..."}
                    </>
                  ) : (
                    isVi ? "Xác nhận hủy phòng" : "Confirm cancellation"
                  )}
                </Button>
              </DialogFooter>
            </DialogContent>
          );
        })()}
      </Dialog>

      {/* MODAL 2: THÔNG BÁO HỦY THÀNH CÔNG */}
      <Dialog
        open={Boolean(cancelResult)}
        onOpenChange={(open) => !open && setCancelResult(null)}
      >
        {cancelResult && (
          <DialogContent className="max-w-md rounded-2xl p-6 text-center sm:p-7">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <DialogTitle className="mt-4 text-center text-xl font-bold text-slate-900 dark:text-slate-100">
              Đã gửi yêu cầu hủy phòng thành công!
            </DialogTitle>
            <DialogDescription className="text-center text-xs text-muted-foreground">
              Mã booking: <strong className="font-mono text-primary">{cancelResult.bookingId}</strong> · {cancelResult.hotelName}
            </DialogDescription>

            <div className="my-3 rounded-xl border border-slate-200 bg-slate-50 dark:bg-slate-800/70 p-4 text-left text-xs space-y-2">
              <div className="flex justify-between items-center text-sm">
                <span className="text-slate-600 dark:text-slate-300">Số tiền hoàn lại:</span>
                <strong
                  className={
                    cancelResult.refundPercent === 0
                      ? "text-slate-800 dark:text-slate-100 font-bold"
                      : "text-emerald-700 dark:text-emerald-300 font-bold text-base"
                  }
                >
                  {formatVnd(cancelResult.refundAmount)}
                </strong>
              </div>
              {cancelResult.reason && (
                <div className="flex justify-between gap-2 border-t border-slate-200/80 pt-2">
                  <span className="text-slate-500 shrink-0">Lý do hủy:</span>
                  <span className="font-medium text-slate-800 dark:text-slate-100 text-right">{cancelResult.reason}</span>
                </div>
              )}
              {cancelResult.bankName && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 shrink-0">Ngân hàng nhận:</span>
                  <span className="font-medium text-slate-800 dark:text-slate-100 text-right">{cancelResult.bankName}</span>
                </div>
              )}
              {cancelResult.bankAccountNumber && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 shrink-0">Tài khoản:</span>
                  <span className="font-mono font-semibold text-primary text-right">
                    {cancelResult.bankAccountNumber} ({cancelResult.bankAccountName})
                  </span>
                </div>
              )}
              {cancelResult.refundPercent === 0 ? (
                <p className="border-t border-slate-200 pt-2 text-[11px] leading-relaxed text-rose-700 dark:text-rose-300">
                  Theo chính sách hủy sát giờ (dưới 24 giờ trước nhận phòng), số tiền hoàn lại là: <strong>0₫</strong>. Phòng đã được giải phóng và thông báo tới lễ tân.
                </p>
              ) : (
                <p className="border-t border-slate-200 pt-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                  Yêu cầu hoàn tiền {formatVnd(cancelResult.refundAmount)} đã được gửi trực tiếp đến bộ phận Lễ tân / Kế toán qua hệ thống thời gian thực và sẽ được chuyển khoản trong <strong>3 - 5 ngày làm việc</strong>.
                </p>
              )}
            </div>

            <DialogFooter className="sm:justify-center">
              <Button
                type="button"
                onClick={() => setCancelResult(null)}
                className="w-full sm:w-auto rounded-full px-8"
              >
                Đã hiểu
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      {/* MODAL 3: XEM CHI TIẾT HÓA ĐƠN ĐẶT PHÒNG */}
      <Dialog
        open={Boolean(invoiceTarget)}
        onOpenChange={(open) => !open && setInvoiceTarget(null)}
      >
        {invoiceTarget && (() => {
          const booking = invoiceTarget;
          const pending = booking.status === "pending_payment";
          const isCancelled = booking.status === "cancelled";
          const selections = booking.roomSelections || [];
          const generalFees = (booking.feeLines || []).filter(
            (fee) => !isRoomSpecificFee(fee),
          );

          return (
            <DialogContent className="max-w-5xl max-h-[92vh] overflow-y-auto rounded-2xl p-5 sm:p-7">
              <DialogHeader className="border-b border-border pb-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <Receipt className="h-6 w-6" />
                    </div>
                    <div>
                      <DialogTitle className="text-xl font-bold text-primary">
                        Chi tiết hóa đơn đặt phòng
                      </DialogTitle>
                      <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                        Mã đặt phòng: <strong className="font-mono text-primary font-bold">#{booking.id}</strong> · Ngày tạo: {new Date(booking.createdAt).toLocaleDateString("vi-VN")}
                      </DialogDescription>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-3.5 py-1 text-xs font-bold ${
                      isCancelled
                        ? "bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200"
                        : pending
                          ? "bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200"
                          : "bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200"
                    }`}
                  >
                    {isCancelled
                      ? "Đã hủy"
                      : pending
                        ? "Chờ thanh toán"
                        : "Đã thanh toán · Xác nhận"}
                  </span>
                </div>

                {/* Thông tin khách sạn & khách nhận phòng */}
                <div className="mt-4 grid gap-3 rounded-xl bg-secondary/50 p-4 text-xs sm:grid-cols-2 border border-border/60 text-left">
                  <div>
                    <p className="font-bold text-primary flex items-center gap-1.5 text-sm">
                      <HotelIcon className="h-4 w-4 text-gold" />
                      {booking.hotelName}
                    </p>
                    <p className="mt-1 text-muted-foreground">
                      Người nhận phòng: <strong className="text-slate-800 dark:text-slate-100">{booking.guestName}</strong>
                    </p>
                    <p className="text-muted-foreground">
                      Liên hệ: <strong className="text-slate-800 dark:text-slate-100">{booking.phone}</strong> · {booking.email}
                    </p>
                  </div>
                  <div className="space-y-1 sm:text-right">
                    <p className="text-muted-foreground">
                      Nhận phòng: <strong className="text-primary">{dateTime(booking.checkIn, booking.arrivalTime || "14:00")}</strong>
                    </p>
                    <p className="text-muted-foreground">
                      Trả phòng: <strong className="text-primary">{dateTime(booking.checkOut, booking.departureTime || "12:00")}</strong>
                    </p>
                    <p className="text-muted-foreground">
                      Thời lượng lưu trú: <strong className="text-slate-800 dark:text-slate-100">{booking.nights} đêm</strong> ({booking.rooms} phòng)
                    </p>
                  </div>
                </div>
              </DialogHeader>

              {/* PHẦN 1: CHI TIẾT THEO PHÒNG (Room breakdown cards chuẩn theo mockup) */}
              <div className="my-3 space-y-3 text-left">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-2">
                    <BedDouble className="h-4 w-4 text-gold" />
                    Chi tiết theo phòng
                  </h3>
                  <Button
                    asChild
                    variant="ghost"
                    size="sm"
                    className="text-xs text-primary font-semibold hover:bg-primary/10 h-7"
                  >
                    <Link to={`/invoices/${booking.id}`}>
                      <FileText className="mr-1 h-3.5 w-3.5" />
                      Mở trang hóa đơn
                    </Link>
                  </Button>
                </div>

                <div className="space-y-3">
                  {selections.length > 0 ? (
                    selections.flatMap((selection) =>
                      selection.stays?.length ? (
                        selection.stays.map((stay, idx) => {
                          const nightly = stay.nightlyPrice || selection.nightlyPrice;
                          const roomPrice = nightly * Math.max(1, stay.nights);
                          const extraGuestCharge =
                            Number(stay.extraGuestCharge || 0) * Math.max(1, stay.nights);
                          const servicesTotal = (stay.services || []).reduce(
                            (sum, s) => sum + (s.total || 0),
                            0,
                          );
                          const staySubTotal = roomPrice + extraGuestCharge + servicesTotal;

                          return (
                            <div
                              key={`${selection.roomId}-${stay.roomCode}-${idx}`}
                              className="rounded-xl border border-slate-200 bg-slate-50/70 dark:bg-slate-800/70 p-4 space-y-2.5 shadow-sm"
                            >
                              {/* Room Header */}
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <span className="rounded bg-primary px-2 py-0.5 text-xs font-bold text-white font-mono">
                                      {stay.roomCode}
                                    </span>
                                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                      {selection.roomNameVi}
                                    </span>
                                    {(stay.offerName || selection.offerName) && (
                                      <span className="inline-flex items-center gap-1 rounded bg-amber-50 dark:bg-amber-950/50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300 border border-amber-200">
                                        <Sparkles className="h-2.5 w-2.5 text-gold" />
                                        {stay.offerName || selection.offerName}
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-1 text-xs text-slate-500">
                                    Nhận <strong className="text-slate-800 dark:text-slate-100">{dateTime(stay.checkIn, booking.arrivalTime || "14:00")}</strong> — Trả <strong className="text-slate-800 dark:text-slate-100">{dateTime(stay.checkOut, booking.departureTime || "12:00")}</strong> · {stay.nights} đêm · {stay.guest?.adults || 1} người lớn{(stay.guest?.children || 0) > 0 ? `, ${stay.guest.children} trẻ em` : ""}
                                  </p>
                                </div>
                                <div className="text-right shrink-0">
                                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                    Cộng phòng này
                                  </span>
                                  <span className="text-base font-bold text-primary">
                                    {formatVnd(staySubTotal)}
                                  </span>
                                </div>
                              </div>

                              {/* Line items */}
                              <div className="border-t border-slate-200 pt-2.5 grid grid-cols-[1fr_auto_auto] gap-x-4 gap-y-2 text-xs items-center">
                                <span className="font-medium text-slate-800 dark:text-slate-100 truncate">Tiền phòng</span>
                                <span className="text-right text-muted-foreground font-mono whitespace-nowrap">
                                  {stay.nights} đêm × {formatVnd(nightly).replace(" đ", "").replace(" ₫", "")}
                                </span>
                                <span className="text-right font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                  {formatVnd(roomPrice)}
                                </span>

                                {extraGuestCharge > 0 && (
                                  <Fragment key="extra-guest">
                                    <span className="font-medium text-amber-800 dark:text-amber-300 truncate">Phụ thu thêm người</span>
                                    <span className="text-right text-muted-foreground font-mono whitespace-nowrap">—</span>
                                    <span className="text-right font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap">+{formatVnd(extraGuestCharge)}</span>
                                  </Fragment>
                                )}

                                {stay.services && stay.services.length > 0 && (
                                  stay.services.map((srv) => (
                                    <Fragment key={srv.id}>
                                      <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 min-w-0 truncate">
                                        <span className="shrink-0 rounded bg-slate-200 px-1 py-0.2 text-[10px] font-mono text-slate-600 dark:text-slate-300 font-semibold">
                                          DV
                                        </span>
                                        <span className="truncate">{srv.name}</span>
                                      </span>
                                      <span className="text-right text-muted-foreground font-mono whitespace-nowrap">
                                        {srv.quantity} × {formatVnd(srv.unitPrice || srv.total / (srv.quantity || 1)).replace(" đ", "").replace(" ₫", "")}
                                      </span>
                                      <span className="text-right font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                        {formatVnd(srv.total)}
                                      </span>
                                    </Fragment>
                                  ))
                                )}
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <div
                          key={selection.roomId}
                          className="rounded-xl border border-slate-200 bg-slate-50/70 dark:bg-slate-800/70 p-4 space-y-2 text-xs"
                        >
                          <div className="flex justify-between items-start">
                            <p className="font-bold text-sm text-slate-900 dark:text-slate-100">{selection.roomNameVi} ({selection.quantity} phòng)</p>
                            <p className="font-bold text-base text-primary">{formatVnd(booking.roomTotal)}</p>
                          </div>
                          <p className="text-slate-500">
                            {booking.checkIn} – {booking.checkOut} ({booking.nights} đêm)
                          </p>
                        </div>
                      ),
                    )
                  ) : (
                    /* Fallback nếu booking được tạo từ chatbot hoặc chưa có roomSelections mảng chi tiết */
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 dark:bg-slate-800/70 p-4 space-y-2.5 shadow-sm">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-primary px-2 py-0.5 text-xs font-bold text-white font-mono">
                              P.101
                            </span>
                            <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                              {booking.roomName || "Phòng nghỉ Sen Việt"}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-500">
                            Nhận <strong className="text-slate-800 dark:text-slate-100">{dateTime(booking.checkIn, booking.arrivalTime || "14:00")}</strong> — Trả <strong className="text-slate-800 dark:text-slate-100">{dateTime(booking.checkOut, booking.departureTime || "12:00")}</strong> · {booking.nights || 1} đêm · {booking.rooms || 1} phòng
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                            Tiền phòng
                          </span>
                          <span className="text-base font-bold text-primary">
                            {formatVnd(booking.roomTotal || booking.total)}
                          </span>
                        </div>
                      </div>

                      <div className="border-t border-slate-200 pt-2.5 grid grid-cols-[1fr_auto_auto] gap-x-4 gap-y-2 text-xs items-center">
                        <span className="font-medium text-slate-800 dark:text-slate-100 truncate">Chi phí lưu trú</span>
                        <span className="text-right text-muted-foreground font-mono whitespace-nowrap">
                          {booking.nights || 1} đêm × {formatVnd((booking.roomTotal || booking.total) / Math.max(1, booking.nights || 1)).replace(" đ", "").replace(" ₫", "")}
                        </span>
                        <span className="text-right font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatVnd(booking.roomTotal || booking.total)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Dịch vụ chung của đơn nếu có */}
                {booking.services && booking.services.length > 0 && (
                  <div className="rounded-xl border border-border bg-card p-4">
                    <p className="font-bold text-xs uppercase tracking-wider text-primary mb-2">
                      Dịch vụ chung đặt kèm
                    </p>
                    <div className="grid grid-cols-[1fr_auto_auto] gap-x-4 gap-y-2 text-xs items-center">
                      {booking.services.map((srv) => (
                        <Fragment key={srv.id}>
                          <span className="text-slate-700 dark:text-slate-200 font-medium truncate">{srv.name}</span>
                          <span className="text-right text-muted-foreground font-mono whitespace-nowrap">
                            {srv.quantity} × {formatVnd(srv.unitPrice || srv.total / (srv.quantity || 1)).replace(" đ", "").replace(" ₫", "")}
                          </span>
                          <strong className="text-right text-slate-900 dark:text-slate-100 whitespace-nowrap">{formatVnd(srv.total)}</strong>
                        </Fragment>
                      ))}
                    </div>
                  </div>
                )}

                {/* Phụ phí khác nếu có */}
                {generalFees.length > 0 && (
                  <div className="rounded-xl border border-border bg-card p-3 space-y-1 text-xs">
                    <p className="font-bold text-primary text-[11px]">Phụ phí khác:</p>
                    {generalFees.map((fee) => (
                      <div key={fee.label} className="flex justify-between text-slate-700 dark:text-slate-200">
                        <span>{fee.label} {fee.detail && `(${fee.detail})`}</span>
                        <strong>{formatVnd(fee.amount)}</strong>
                      </div>
                    ))}
                  </div>
                )}

                {/* PHẦN 2: CHƯƠNG TRÌNH KHUYẾN MÃI & ƯU ĐÃI ĐÃ ÁP DỤNG */}
                {booking.discount > 0 && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 dark:bg-emerald-950/50 p-3.5 flex items-center justify-between text-xs text-emerald-900 dark:text-emerald-300">
                    <div className="flex items-center gap-2">
                      <Tag className="h-4 w-4 text-emerald-600 shrink-0" />
                      <div>
                        <p className="font-bold">Ưu đãi / Khuyến mãi đã áp dụng</p>
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-300">Mã giảm giá đặt phòng hoặc chiết khấu thành viên</p>
                      </div>
                    </div>
                    <strong className="text-sm font-extrabold text-emerald-700 dark:text-emerald-300">
                      -{formatVnd(booking.discount)}
                    </strong>
                  </div>
                )}

                {/* PHẦN 3: BẢNG TỔNG KẾT TÀI CHÍNH */}
                <div className="rounded-2xl border-2 border-primary/20 bg-slate-50 dark:bg-slate-800/70 p-5 text-xs space-y-2">
                  <p className="font-bold uppercase tracking-wider text-primary text-xs pb-1.5 border-b border-border">
                    Bảng kê quyết toán hóa đơn
                  </p>

                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>Tổng tiền phòng:</span>
                    <strong className="text-slate-900 dark:text-slate-100">{formatVnd(booking.roomTotal)}</strong>
                  </div>

                  {booking.services && booking.services.length > 0 && (
                    <div className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>Tổng tiền dịch vụ:</span>
                      <strong className="text-slate-900 dark:text-slate-100">
                        {formatVnd(booking.services.reduce((s, item) => s + (item.total || 0), 0))}
                      </strong>
                    </div>
                  )}

                  {Number(booking.extraGuestCharge || 0) > 0 && (
                    <div className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>Tổng phụ thu khách thêm:</span>
                      <strong className="text-slate-900 dark:text-slate-100">{formatVnd(booking.extraGuestCharge)}</strong>
                    </div>
                  )}

                  {booking.discount > 0 && (
                    <div className="flex justify-between text-emerald-700 dark:text-emerald-300 font-semibold">
                      <span>Giảm giá khuyến mãi:</span>
                      <strong>-{formatVnd(booking.discount)}</strong>
                    </div>
                  )}

                  {false && booking.vat > 0 && (
                    <div className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>Thuế giá trị gia tăng (VAT 8%):</span>
                      <strong className="text-slate-900 dark:text-slate-100">{formatVnd(booking.vat)}</strong>
                    </div>
                  )}

                  {booking.serviceFee > 0 && (
                    <div className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>Phí dịch vụ khách sạn:</span>
                      <strong className="text-slate-900 dark:text-slate-100">{formatVnd(booking.serviceFee)}</strong>
                    </div>
                  )}

                  <div className="flex justify-between items-center border-t-2 border-primary/30 pt-3 text-base font-extrabold text-primary">
                    <span>TỔNG CỘNG THANH TOÁN:</span>
                    <span className="text-xl text-primary font-bold">
                      {formatVnd(booking.total)}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap justify-between items-center border-t border-border pt-2.5 text-muted-foreground text-[11px]">
                    <span>Phương thức thanh toán: <strong className="text-slate-800 dark:text-slate-100">{paymentLabels[booking.paymentMethod] || "Chuyển khoản"}</strong></span>
                    <span>Trạng thái: <strong className={pending ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300"}>{labels[booking.status]}</strong></span>
                  </div>
                </div>
              </div>

              <DialogFooter className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-between items-center border-t border-border pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setInvoiceTarget(null)}
                  className="rounded-full w-full sm:w-auto px-6"
                >
                  Đóng
                </Button>

                <Button
                  asChild
                  className="rounded-full w-full sm:w-auto px-6 bg-primary"
                >
                  <Link to={`/invoices/${booking.id}`}>
                    <Printer className="mr-2 h-4 w-4" />
                    Xem & in hóa đơn chi tiết
                  </Link>
                </Button>
              </DialogFooter>
            </DialogContent>
          );
        })()}
      </Dialog>
    </main>
  );
}
