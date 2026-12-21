import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  Banknote,
  ChevronLeft,
  Clock,
  CreditCard,
  LockKeyhole,
  QrCode,
  RefreshCw,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toLocalDateStr } from "@/lib/utils";
import BookingSummaryPanel from "@/components/booking/BookingSummaryPanel";
import { formatVnd } from "@/data/hotels";
import {
  getCancellationPolicy,
  isRoomSpecificFee,
  saveBooking,
  type Booking,
  type BookingFee,
  type BookingService,
  type GuestForm,
  type RoomSelection,
  type RoomStay,
} from "@/lib/bookings";
import { useAuth } from "@/lib/auth";
import {
  getSavedPromotionCodes,
} from "@/lib/savedPromotions";
import { useLanguage } from "@/lib/i18n";
import { useGetActivePromotionsQuery, useGetMySavedPromotionsQuery } from "@/services/promotionApi";
import { useCreateCustomerBookingMutation, useGetMyBookingsQuery } from "@/services/bookingApi";
import { useGetPublicHotelsQuery } from "@/services/hotelApi";
import BookingStepper from "@/components/BookingStepper";

const fallbackGuestForms = (params: URLSearchParams): GuestForm[] => {
  try {
    const parsed = JSON.parse(params.get("guests") || "[]");
    if (Array.isArray(parsed) && parsed.length) return parsed;
  } catch {
    return [];
  }
  return [
    {
      adults: Number(params.get("adults") || 1),
      children: Number(params.get("children") || 0),
      infants: 0,
    },
  ];
};

function parseSelections(params: URLSearchParams): RoomSelection[] {
  try {
    const parsed = JSON.parse(params.get("roomSelections") || "null");
    if (Array.isArray(parsed) && parsed.length)
      return parsed as RoomSelection[];
  } catch {
    return [];
  }
  const roomName = params.get("room") || "Phòng Tiêu Chuẩn";
  const guests = fallbackGuestForms(params);
  const quantity = Number(params.get("rooms") || 1);
  const nightlyPrice = Number(params.get("roomPrice") || 0);
  const checkIn = params.get("checkIn") || "";
  const checkOut = params.get("checkOut") || "";
  return [
    {
      roomId: "legacy",
      roomName,
      roomNameVi: roomName,
      quantity,
      nightlyPrice,
      guestForms: Array.from(
        { length: quantity },
        (_, index) => guests[index] || guests[0],
      ),
      includedCapacity: { adults: 1, children: 1, infants: 1 },
      checkIn,
      checkOut,
      nights: Number(params.get("nights") || 1),
      extraAdults: 0,
      extraChildren: 0,
      extraGuestCount: 0,
      extraGuestCharge: 0,
      offerId: "legacy",
      offerName: "Gói ưu đãi đã chọn",
      offerCancellationPolicy: "Theo chính sách của booking.",
    },
  ];
}

function parseServices(params: URLSearchParams): BookingService[] {
  try {
    const parsed = JSON.parse(params.get("services") || "[]");
    return Array.isArray(parsed) ? (parsed as BookingService[]) : [];
  } catch {
    return [];
  }
}

function selectionStays(selection: RoomSelection): RoomStay[] {
  if (selection.stays?.length) return selection.stays;
  return Array.from({ length: selection.quantity }, (_, index) => ({
    roomCode: selection.roomCodes?.[index] || `Phòng ${index + 1}`,
    checkIn: selection.checkIn || "",
    checkOut: selection.checkOut || "",
    nights: selection.nights || 0,
    guest: selection.guestForms[index] ||
      selection.guestForms[0] || { adults: 1, children: 0, infants: 0 },
    extraGuestCharge:
      selection.extraGuestCharge / Math.max(1, selection.quantity),
    nightlyPrice: selection.nightlyPrice,
    offerId: selection.offerId,
    offerName: selection.offerName,
    offerCancellationPolicy: selection.offerCancellationPolicy,
  }));
}

const cancellationDeadlineFor = (checkIn: string) => {
  if (!checkIn) return "";
  const checkInDate = new Date(`${checkIn}T14:00:00`);
  const deadline = new Date(checkInDate.getTime() - 72 * 3600 * 1000);
  return deadline > new Date() ? deadline.toISOString() : "";
};

export default function Checkout() {
  const { user } = useAuth();
  const { language } = useLanguage();
  const isEn = language === "en";
  const location = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { data: publicHotels = [], isLoading: hotelsLoading, isError: hotelsError } = useGetPublicHotelsQuery();
  const hotelId = Number(params.get("hotel"));
  const hotel = publicHotels.find((item) => item.id === hotelId);
  const [name, setName] = useState(
    params.get("guestName") || user?.name || params.get("fullName") || params.get("name") || "",
  );
  const [phone, setPhone] = useState(
    params.get("guestPhone") || user?.phone || params.get("phone") || "",
  );
  const [email, setEmail] = useState(
    params.get("guestEmail") || user?.email || params.get("email") || "",
  );
  const [cccd, setCccd] = useState(
    params.get("guestCccd") || user?.cccd || user?.identityNumber || "",
  );
  const [request, setRequest] = useState(params.get("specialRequest") || "");

  useEffect(() => {
    if (user) {
      if (user.name) setName((prev) => prev || user.name || "");
      if (user.phone) setPhone((prev) => prev || user.phone || "");
      if (user.email) setEmail((prev) => prev || user.email || "");
      if (user.cccd || user.identityNumber) setCccd((prev) => prev || user.cccd || user.identityNumber || "");
    }
  }, [user]);
  const [promo, setPromo] = useState(params.get("promo") || "");
  const [savedPromotionCodes, setSavedPromotionCodes] = useState<string[]>(() =>
    getSavedPromotionCodes(user?.email),
  );
  const [payment, setPayment] = useState<Booking["paymentMethod"]>("qr");
  const [error, setError] = useState("");
  const [paymentState, setPaymentState] = useState<"idle" | "processing">(
    "idle",
  );

  const paymentTimeoutMinutes =
    hotel?.paymentTimeoutMinutes && hotel.paymentTimeoutMinutes >= 1
      ? hotel.paymentTimeoutMinutes
      : 5;

  // Bộ đếm thời gian giữ phòng theo cấu hình chi nhánh (mặc định 5 phút)
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() => {
    const key = `senviet_checkout_timer_${params.get("hotel") || "draft"}`;
    const saved = sessionStorage.getItem(key);
    const now = Date.now();
    const totalSecs = paymentTimeoutMinutes * 60;
    if (saved) {
      const startTime = parseInt(saved, 10);
      const elapsed = Math.floor((now - startTime) / 1000);
      const left = totalSecs - elapsed;
      if (left > 0) return left;
    }
    sessionStorage.setItem(key, String(now));
    return totalSecs;
  });

  useEffect(() => {
    const key = `senviet_checkout_timer_${params.get("hotel") || "draft"}`;
    const saved = sessionStorage.getItem(key);
    const now = Date.now();
    const totalSecs = paymentTimeoutMinutes * 60;
    if (saved) {
      const startTime = parseInt(saved, 10);
      const elapsed = Math.floor((now - startTime) / 1000);
      setRemainingSeconds(Math.max(0, totalSecs - elapsed));
    } else {
      setRemainingSeconds(totalSecs);
    }
  }, [paymentTimeoutMinutes, params]);

  useEffect(() => {
    const interval = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const formatCountdown = (secs: number) => {
    const m = Math.floor(secs / 60).toString().padStart(2, "0");
    const s = (secs % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  };
  const paramsKey = params.toString();
  const [selections, setSelections] = useState<RoomSelection[]>(() =>
    parseSelections(params),
  );
  useEffect(() => {
    setSelections(parseSelections(new URLSearchParams(paramsKey)));
  }, [paramsKey]);

  const handleRemoveRoom = (
    roomId: string,
    stayIndex: number,
    roomCode?: string,
  ) => {
    setSelections((current) => {
      const next: RoomSelection[] = [];
      for (const sel of current) {
        if (sel.roomId !== roomId) {
          next.push(sel);
          continue;
        }
        if (sel.quantity <= 1) {
          continue;
        }
        const nextQty = sel.quantity - 1;
        const nextStays = sel.stays
          ? sel.stays.filter((_, i) => i !== stayIndex)
          : undefined;
        const nextGuestForms = (sel.guestForms || []).filter(
          (_, i) => i !== stayIndex,
        );
        const nextRoomCodes = (sel.roomCodes || []).filter(
          (_, i) => i !== stayIndex,
        );
        next.push({
          ...sel,
          quantity: nextQty,
          stays: nextStays,
          guestForms: nextGuestForms,
          roomCodes: nextRoomCodes,
        });
      }
      return next;
    });
  };

  const services = useMemo(() => parseServices(params), [params]);
  const [createCustomerBooking] = useCreateCustomerBookingMutation();
  const { data: myBookings = [] } = useGetMyBookingsQuery(undefined, {
    skip: !user,
  });
  const { data: activePromotions = [] } = useGetActivePromotionsQuery();

  const { data: savedPromosBackend } = useGetMySavedPromotionsQuery(undefined, {
    skip: !user || !user.userId,
  });

  const [runtimeUsedCodes, setRuntimeUsedCodes] = useState<string[]>([]);

  const usedPromoCodesSet = useMemo(() => {
    const set = new Set<string>(runtimeUsedCodes.map((c) => c.trim().toUpperCase()));
    try {
      const key = `senviet_used_promos_${(user?.email || "guest").toLowerCase()}`;
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((c) => set.add(String(c).trim().toUpperCase()));
        }
      }
    } catch {}
    if (savedPromosBackend) {
      savedPromosBackend
        .filter((sp) => sp.isUsed)
        .forEach((sp) => {
          const codeVal = sp.promotionCode || (sp.code ? sp.code.split("-")[0] : sp.code);
          if (codeVal) set.add(String(codeVal).trim().toUpperCase());
        });
    }
    // Đồng bộ thêm các mã đã từng áp dụng trong lịch sử booking của tài khoản (kể cả chưa lưu vào ví voucher)
    if (Array.isArray(myBookings) && myBookings.length > 0) {
      myBookings.forEach((b: any) => {
        const pId = b?.promotionId;
        if (pId != null) {
          const matched = activePromotions.find((ap) => String(ap.id) === String(pId));
          if (matched?.code) {
            set.add(matched.code.trim().toUpperCase());
          }
        }
        const pCode = b?.promotionCode;
        if (pCode) {
          set.add(String(pCode).trim().toUpperCase());
        }
      });
    }
    return set;
  }, [user?.email, savedPromosBackend, myBookings, activePromotions, runtimeUsedCodes]);

  useEffect(() => {
    const update = () => {
      const localCodes = getSavedPromotionCodes(user?.email);
      const backendCodes = savedPromosBackend
        ? savedPromosBackend.map((sp) => sp.code || sp.promotionCode)
        : [];
      const allCodes = Array.from(new Set([...backendCodes, ...localCodes]));
      setSavedPromotionCodes((prev) =>
        prev.length === allCodes.length && prev.every((c, idx) => c === allCodes[idx])
          ? prev
          : allCodes,
      );
    };

    update();
    window.addEventListener("senviet_saved_promotions_changed", update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener("senviet_saved_promotions_changed", update);
      window.removeEventListener("storage", update);
    };
  }, [user?.email, savedPromosBackend]);

  const hotelTarget = hotel?.name || String(hotelId);

  const matchedActivePromo = useMemo(() => {
    if (!promo.trim()) return null;
    return activePromotions.find(
      (p) => p.code.trim().toUpperCase() === promo.trim().toUpperCase(),
    );
  }, [promo, activePromotions]);

  const matchedSavedPromo = useMemo(() => {
    const cleanCode = promo.trim().toUpperCase();
    if (!cleanCode) return null;
    return savedPromosBackend?.find(
      (savedPromo) =>
        !savedPromo.isUsed &&
        ((savedPromo.promotionCode &&
          savedPromo.promotionCode.toUpperCase() === cleanCode) ||
          (savedPromo.code &&
            (savedPromo.code.toUpperCase() === cleanCode ||
              savedPromo.code.toUpperCase().startsWith(cleanCode)))),
    );
  }, [promo, savedPromosBackend]);
  const selectedPromo = matchedActivePromo || matchedSavedPromo;
  const isWelcomeVoucherSelected =
    matchedSavedPromo?.promotionCode?.toUpperCase() === "WELCOME100";

  const promoApplicability = useMemo(() => {
    if (!promo) return { applicable: true };
    const cleanCode = promo.trim().toUpperCase();
    const promoHotelId = matchedActivePromo?.hotelId ?? matchedSavedPromo?.hotelId;
    const promoHotelName = matchedActivePromo?.hotelName ?? matchedSavedPromo?.hotelName;
    if (promoHotelId != null && Number(promoHotelId) !== Number(hotelId)) {
      return {
        applicable: false,
        reason: isEn
          ? `This code only applies to ${promoHotelName || `branch #${promoHotelId}`}.`
          : `Mã ${cleanCode} chỉ áp dụng tại ${promoHotelName || `chi nhánh #${promoHotelId}`}.`,
      };
    }
    return { applicable: true };
  }, [promo, hotelId, matchedActivePromo, matchedSavedPromo, isEn]);

  const arrivalTime = params.get("arrivalTime") || "14:00";
  const departureTime = params.get("departureTime") || "12:00";
  const roomCount = selections.reduce(
    (sum, selection) => sum + Number(selection.quantity || 0),
    0,
  );
  const roomSubtotal = selections.reduce(
    (sum, selection) =>
      sum +
      selectionStays(selection).reduce(
        (staySum, stay) =>
          staySum +
          (stay.stayTotal ??
            (stay.nightlyPrice || selection.nightlyPrice) *
              Math.max(0, stay.nights)),
        0,
      ),
    0,
  );
  const extraGuestCharge = selections.reduce(
    (sum, selection) =>
      sum +
      selectionStays(selection).reduce(
        (staySum, stay) =>
          staySum +
          Number(stay.extraGuestCharge || 0) * Math.max(0, stay.nights),
        0,
      ),
    0,
  );
  const serviceTotal = services.reduce(
    (sum, service) => sum + service.total,
    0,
  );
  const savedPromotionItems = useMemo(() => {
    const nowMs = Date.now();
    const isNotExpired = (endDate?: string) => {
      if (!endDate) return true;
      const t = new Date(endDate).getTime();
      return Number.isNaN(t) || t >= nowMs;
    };
    const bookingTotal = roomSubtotal + extraGuestCharge + serviceTotal;
    const candidateCodes = Array.from(
      new Set([
        ...savedPromotionCodes.map((c) => c.trim().toUpperCase()),
        ...activePromotions.map((ap) => ap.code.trim().toUpperCase()),
      ]),
    );

    const items = candidateCodes
      .map((cleanCode) => {
        const backendMatch = savedPromosBackend?.find(
          (sp) =>
            (sp.promotionCode && sp.promotionCode.toUpperCase() === cleanCode) ||
            (sp.code && sp.code.toUpperCase().startsWith(cleanCode)),
        );
        const activeMatch = activePromotions.find(
          (ap) => ap.code.trim().toUpperCase() === cleanCode,
        );
        if (!backendMatch && !activeMatch) return null;

        const isWelcomeVoucher =
          cleanCode === "WELCOME100" ||
          backendMatch?.promotionCode?.toUpperCase() === "WELCOME100";
        const endDate = backendMatch?.endDate || activeMatch?.endDate;
        const expired = !isNotExpired(endDate);
        const isAlreadyUsed =
          Boolean(backendMatch?.isUsed) || usedPromoCodesSet.has(cleanCode);
        const promoHotelId = activeMatch?.hotelId ?? backendMatch?.hotelId;
        const promoHotelName = activeMatch?.hotelName ?? backendMatch?.hotelName;
        const hotelOk =
          promoHotelId == null || Number(promoHotelId) === Number(hotelId);
        const promoType = String(
          activeMatch?.type || backendMatch?.type || "TOTAL",
        ).toUpperCase();
        const minBookingVal = Number(
          activeMatch?.minBookingValue ?? backendMatch?.minBookingValue ?? 0,
        );
        const minFailed =
          minBookingVal > 0 &&
          (bookingTotal < minBookingVal ||
            (isWelcomeVoucher && bookingTotal === minBookingVal));
        const needsService = promoType === "SERVICE" && serviceTotal <= 0;

        let disabledLabel = "";
        let reason: string | undefined;
        if (isAlreadyUsed) {
          disabledLabel = isEn ? "Used" : "Đã sử dụng";
          reason = isEn
            ? "Already used on a previous booking"
            : "Bạn đã sử dụng mã này trước đó";
        } else if (expired) {
          disabledLabel = isEn ? "Expired" : "Hết hạn";
          reason = isEn ? "Promotion has expired" : "Mã khuyến mãi đã hết hạn";
        } else if (!hotelOk) {
          disabledLabel = isEn ? "Other branch" : "Khác chi nhánh";
          reason = isEn
            ? `Only valid at ${promoHotelName || `branch #${promoHotelId}`}`
            : `Chỉ áp dụng tại ${promoHotelName || `chi nhánh #${promoHotelId}`}`;
        } else if (needsService) {
          disabledLabel = isEn ? "Need service" : "Chưa đủ ĐK";
          reason = isEn
            ? "Add a service in Step 3 to use this voucher"
            : "Cần chọn thêm dịch vụ đi kèm ở Bước 3";
        } else if (minFailed) {
          const shortfall = Math.max(0, minBookingVal - bookingTotal);
          disabledLabel = isEn ? "Min spend" : "Chưa đủ ĐK";
          reason = isEn
            ? `Min order ${formatVnd(minBookingVal)} (need ${formatVnd(shortfall)} more)`
            : `Đơn tối thiểu ${formatVnd(minBookingVal)} (thiếu ${formatVnd(shortfall)})`;
        }

        const applicable = !disabledLabel;
        const source = backendMatch || activeMatch!;
        const discountText =
          source.discountType === "PERCENTAGE" || source.discountValue <= 100
            ? `Giảm ${source.discountValue}%`
            : `Giảm ${formatVnd(source.discountValue)}`;

        return {
          code: backendMatch?.code || activeMatch?.code || cleanCode,
          name:
            (isWelcomeVoucher
              ? isEn
                ? "Welcome voucher"
                : "Ưu đãi mừng đăng ký"
              : undefined) ||
            backendMatch?.title ||
            activeMatch?.name ||
            (isEn ? "Sen Việt promotion" : "Ưu đãi Sen Việt"),
          discountText,
          applicable,
          disabledLabel,
          reason,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    // Shopee-style sorting: eligible vouchers on top, greyed-out ineligible ones below
    items.sort((a, b) => Number(b.applicable) - Number(a.applicable));
    return items;
  }, [
    savedPromotionCodes,
    savedPromosBackend,
    activePromotions,
    usedPromoCodesSet,
    hotelId,
    roomSubtotal,
    extraGuestCharge,
    serviceTotal,
    isEn,
  ]);
  const roomServiceLines = useMemo<BookingService[]>(
    () =>
      selections.flatMap((selection) =>
        selectionStays(selection).flatMap((stay) =>
          (stay.services || []).map((service) => ({
            ...service,
            roomCode: service.roomCode || stay.roomCode,
            roomName: service.roomName || selection.roomNameVi,
          })),
        ),
      ),
    [selections],
  );
  const totalNights = Math.max(
    0,
    ...selections.flatMap((selection) =>
      selectionStays(selection).map((stay) => stay.nights),
    ),
  );
  const promoMinBookingFailed = useMemo(() => {
    if (!selectedPromo || !selectedPromo.minBookingValue) return false;
    const bookingTotal = roomSubtotal + extraGuestCharge + serviceTotal;
    return (
      bookingTotal < selectedPromo.minBookingValue ||
      (isWelcomeVoucherSelected && bookingTotal === selectedPromo.minBookingValue)
    );
  }, [
    selectedPromo,
    roomSubtotal,
    extraGuestCharge,
    serviceTotal,
    isWelcomeVoucherSelected,
  ]);

  const backendDiscount = useMemo(() => {
    if (!selectedPromo || promoMinBookingFailed || !promoApplicability.applicable) return 0;
    const isPercentage =
      selectedPromo.discountType === "PERCENTAGE" ||
      String(selectedPromo.type).toUpperCase().includes("PERCENT") ||
      selectedPromo.discountValue <= 100;

    const scope = String(selectedPromo.type).toUpperCase();
    const applicableAmount =
      scope === "SERVICE"
        ? serviceTotal
        : scope === "TOTAL"
        ? roomSubtotal + serviceTotal
        : roomSubtotal;

    if (isPercentage) {
      const calculated = Math.round((applicableAmount * selectedPromo.discountValue) / 100);
      return selectedPromo.maxDiscountAmount
        ? Math.min(calculated, selectedPromo.maxDiscountAmount)
        : calculated;
    }
    return Math.min(selectedPromo.discountValue || 0, applicableAmount);
  }, [selectedPromo, promoMinBookingFailed, roomSubtotal, serviceTotal]);

  const promoAlreadyUsed = useMemo(() => {
    const clean = promo.trim().toUpperCase();
    if (!clean) return false;
    return (
      usedPromoCodesSet.has(clean) ||
      Boolean(
        savedPromosBackend?.some(
          (savedPromo) =>
            savedPromo.isUsed &&
            ((savedPromo.promotionCode &&
              savedPromo.promotionCode.toUpperCase() === clean) ||
              (savedPromo.code &&
                (savedPromo.code.toUpperCase() === clean ||
                  savedPromo.code.toUpperCase().startsWith(clean)))),
        ),
      )
    );
  }, [promo, usedPromoCodesSet, savedPromosBackend]);

  const effectiveDiscount = selectedPromo ? backendDiscount : 0;
  const discount = promoAlreadyUsed ? 0 : effectiveDiscount;
  const taxableSubtotal = Math.max(
    0,
    roomSubtotal + extraGuestCharge + serviceTotal - discount,
  );
  const vat = 0; // Website không áp dụng thuế VAT
  const serviceFee = 0;
  const total = taxableSubtotal + vat;
  const firstCheckIn =
    selections
      .flatMap((selection) =>
        selectionStays(selection).map((stay) => stay.checkIn),
      )
      .filter(Boolean)
      .sort()[0] ||
    params.get("checkIn") ||
    "";
  const checkOutDates = selections
    .flatMap((selection) =>
      selectionStays(selection).map((stay) => stay.checkOut),
    )
    .filter(Boolean)
    .sort();
  const lastCheckOut =
    checkOutDates[checkOutDates.length - 1] || params.get("checkOut") || "";
  const feeLines = useMemo<BookingFee[]>(
    () => [
      ...(extraGuestCharge > 0
        ? [
            {
              label: "Phụ thu vượt sức chứa",
              amount: extraGuestCharge,
              detail: "Theo chính sách khách sạn (người lớn / trẻ em, miễn phí em bé)",
              scope: "room" as const,
              kind: "surcharge" as const,
            },
          ]
        : []),
      ...(roomServiceLines.length ? roomServiceLines : services).map(
        (service) => ({
          label: `${service.roomCode ? `${service.roomName || "Phòng"} · ${service.roomCode} — ` : ""}Dịch vụ: ${service.name}`,
          amount: service.total,
          detail: `${service.quantity} đơn vị × ${formatVnd(service.unitPrice)}`,
          scope: "room" as const,
          kind: "service" as const,
        }),
      ),
    ],
    [
      extraGuestCharge,
      services,
      roomServiceLines,
    ],
  );
  const commonFeeLines = feeLines.filter((fee) => !isRoomSpecificFee(fee));
  const subtotalBeforeDiscount = taxableSubtotal + discount;
  const hasValidDraft = Boolean(
    params.get("hotel") &&
    selections.length &&
    roomCount > 0 &&
    selections.every(
      (selection) =>
        selection.nightlyPrice > 0 &&
        selectionStays(selection).every((stay) => stay.nights > 0),
    ),
  );

  if (!hasValidDraft)
    return (
      <main className="container flex min-h-[55vh] items-center justify-center py-16">
        <div className="max-w-lg rounded-3xl border border-border bg-card p-8 text-center shadow-xl">
          <h1 className="font-display text-3xl font-bold text-primary">
            Thông tin đặt phòng chưa đầy đủ
          </h1>
          <p className="mt-3 text-muted-foreground">
            Vui lòng chọn khách sạn, ngày lưu trú hợp lệ và ít nhất một loại
            phòng trước khi thanh toán.
          </p>
          <Button asChild className="mt-6 rounded-full">
            <Link to="/hotels">Chọn phòng</Link>
          </Button>
        </div>
      </main>
    );
  if (!user)
    return (
      <main className="container flex min-h-[55vh] items-center justify-center py-16">
        <div className="max-w-lg rounded-3xl border border-border bg-card p-8 text-center shadow-xl">
          <LockKeyhole className="mx-auto h-10 w-10 text-primary" />
          <h1 className="mt-5 font-display text-3xl font-bold text-primary">
            {language === "vi"
              ? "Đăng nhập để thanh toán"
              : "Log in to continue"}
          </h1>
          <p className="mt-3 text-muted-foreground">
            {language === "vi"
              ? "Bạn có thể đăng ký ngay hoặc đăng nhập trước khi hoàn tất đặt phòng."
              : "Sign up or log in before completing your reservation."}
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Button asChild className="rounded-full">
              <Link
                to="/register"
                state={{ from: `${location.pathname}${location.search}` }}
              >
                Đăng ký
              </Link>
            </Button>
            <Button asChild variant="outline" className="rounded-full">
              <Link
                to="/login"
                state={{ from: `${location.pathname}${location.search}` }}
              >
                Đăng nhập
              </Link>
            </Button>
          </div>
        </div>
      </main>
    );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (promo && promoAlreadyUsed) {
      return setError(isEn ? "This promo code has already been used by your account. Please clear or choose a different code." : "Mã ưu đãi này đã được tài khoản của bạn sử dụng ở đơn trước. Vui lòng xóa mã hoặc chọn mã khác.");
    }
    if (!hotel || !Number.isSafeInteger(hotelId) || hotelId <= 0) {
      return setError(
        hotelsError
          ? (isEn ? "Unable to load hotel information." : "Không thể tải thông tin khách sạn.")
          : (isEn ? "Hotel information is still loading." : "Thông tin khách sạn đang được tải."),
      );
    }
    if (!name || !phone || !email)
      return setError(isEn ? "Please fill in all guest representative information." : "Vui lòng điền đủ thông tin người đại diện nhận phòng.");
    if (!cccd)
      return setError(isEn ? "Please enter the Citizen ID / Passport of the guest representative." : "Vui lòng nhập số CCCD / CMND của người đại diện nhận phòng.");
    const todayStr = toLocalDateStr();
    const pastSelection = selections.find((s) => s.checkIn && s.checkIn < todayStr);
    if (pastSelection) {
      return setError(isEn ? `Check-in date (${pastSelection.checkIn}) is in the past compared to today (${todayStr}). Please choose valid stay dates.` : `Ngày nhận phòng (${pastSelection.checkIn}) đã ở trong quá khứ so với ngày hiện tại (${todayStr}). Vui lòng chọn lại ngày lưu trú.`);
    }
    setError("");
    setPaymentState("processing");

    // Chuẩn bị danh sách chi tiết đặt phòng (BookingDetails) khớp với Backend DTO
    const bookingDetailsPayload = selections.flatMap((selection) => {
      const stays = selectionStays(selection);
      return stays.map((stay, stayIndex) => {
        const rawRoomId = String(stay.roomId || selection.roomId || "");
        let roomId = rawRoomId;
        const typeKey = (selection.roomNameVi || selection.roomName || String(selection.roomId) || "").toLowerCase();
        const suffix = stayIndex > 0 ? "102" : "101";
        const suffixDlx = stayIndex > 0 ? "202" : "201";
        const suffixSui = stayIndex > 0 ? "302" : "301";
        const suffixFam = stayIndex > 0 ? "402" : "401";

        if (!roomId || roomId === "undefined" || roomId === "legacy" || roomId.length < 5 || roomId.startsWith("ROOM20260922")) {
          if (typeKey.includes("tiêu chuẩn") || typeKey.includes("standard") || roomId === "101" || roomId === "102") {
            roomId = `ROOM_H${hotelId}_${suffix}`;
          } else if (typeKey.includes("cao cấp") || typeKey.includes("deluxe") || roomId === "103" || roomId === "104") {
            roomId = `ROOM_H${hotelId}_${suffixDlx}`;
          } else if (typeKey.includes("suite") || roomId === "201" || roomId === "202") {
            roomId = `ROOM_H${hotelId}_${suffixSui}`;
          } else if (typeKey.includes("gia đình") || typeKey.includes("family") || roomId === "203" || roomId === "204") {
            roomId = `ROOM_H${hotelId}_${suffixFam}`;
          } else {
            roomId = `ROOM_H${hotelId}_${suffix}`;
          }
        }
        const checkInTime = `${stay.checkIn || firstCheckIn}T${arrivalTime}:00`;
        const checkOutTime = `${stay.checkOut || lastCheckOut}T${departureTime}:00`;
        const numAdults = stay.guest?.adults ?? 1;
        const numChildren = stay.guest?.children ?? 0;
        const numInfants = stay.guest?.infants ?? 0;
        const nightly = stay.nightlyPrice || selection.nightlyPrice;
        const baseRoomPricePerNight = nightly;
        const roomSubTotal =
          nightly * Math.max(1, stay.nights) +
          (stay.extraGuestCharge || 0) * Math.max(1, stay.nights);
        const serviceRequests = (stay.services || []).map((srv) => ({
          serviceId: String(srv.id || 1),
          quantity: srv.quantity || 1,
          unitPrice: srv.unitPrice || 0,
          totalPrice: srv.total || ((srv.unitPrice || 0) * (srv.quantity || 1)),
        }));
        const serviceSubTotal = (stay.services || []).reduce(
          (s, item) => s + (item.total || (item.unitPrice || 0) * (item.quantity || 1)),
          0,
        );
        const totalPrice = roomSubTotal + serviceSubTotal;

        return {
          roomId,
          checkInTime,
          checkOutTime,
          numAdults,
          numChildren,
          numInfants,
          baseRoomPricePerNight,
          roomSubTotal,
          serviceSubTotal,
          totalPrice,
          serviceRequests: serviceRequests.length ? serviceRequests : undefined,
        };
      });
    });

    let generatedId = "";
    let createdBookingStatus = "";
    let createdBookingAmount = Number.NaN;

    try {
      const rawCustomerId = (user as any)?.customerId || (user as any)?.userId;
      let customerId = String(rawCustomerId || "");
      if (!customerId || customerId === "0" || customerId === "undefined" || customerId === "4" || customerId === "201") {
        if (user?.email === "huynhvanhieu416@gmail.com") customerId = "64375436-23e0-4ff9-b48e-53658df5cb45";
        else if (user?.email === "customer@senviet.vn") customerId = "CUS_201";
        else customerId = user?.email || "CUS_201";
      }
      const cleanPromo = promo.trim().toUpperCase();
      const selectedSavedPromo =
        cleanPromo && !promoMinBookingFailed ? matchedSavedPromo : undefined;
      const customerPromotionIdToSend = selectedSavedPromo ? String(selectedSavedPromo.id ?? selectedSavedPromo.savedId ?? selectedSavedPromo.promotionId ?? "") : null;
      const promotionIdToSend =
        !customerPromotionIdToSend && matchedActivePromo && !promoMinBookingFailed
          ? String(matchedActivePromo.id)
          : null;
      const res = await createCustomerBooking({
        customerId,
        customerEmail: user?.email,
        hotelId,
        bookingChannel: "ONLINE",
        paymentMethod: payment === "cash" ? "CASH" : "PAYOS",
        customerPromotionId: customerPromotionIdToSend,
        promotionId: promotionIdToSend,
        bookingDetails: bookingDetailsPayload,
      }).unwrap();

      if (res && res.bookingId) {
        generatedId = String(res.bookingId);
        createdBookingStatus = String(res.bookingStatus || "");
        createdBookingAmount = Number(res.finalAmount);
        if (cleanPromo && !promoAlreadyUsed) {
          try {
            const mapRaw = localStorage.getItem("senviet_booking_promos");
            const map = mapRaw ? JSON.parse(mapRaw) : {};
            map[generatedId] = cleanPromo;
            localStorage.setItem("senviet_booking_promos", JSON.stringify(map));
          } catch {}
        }
      } else {
        throw new Error("Backend không trả về bookingId hợp lệ");
      }
    } catch (err: any) {
      console.error("Lưu booking vào Backend thất bại:", err);
      setPaymentState("idle");
      const errorMsg =
        err?.data?.message ||
        err?.message ||
        "Không thể kết nối đến Backend (Port 8081). Hãy đảm bảo Backend trong IntelliJ đang chạy!";
      const cleanPromoErr = promo.trim().toUpperCase();
      if (
        cleanPromoErr &&
        (err?.data?.code === 8036 || String(errorMsg).toLowerCase().includes("đã sử dụng"))
      ) {
        try {
          const key = `senviet_used_promos_${(user?.email || "guest").toLowerCase()}`;
          const raw = localStorage.getItem(key);
          const list: string[] = raw ? JSON.parse(raw) : [];
          if (!list.includes(cleanPromoErr)) {
            localStorage.setItem(key, JSON.stringify([...list, cleanPromoErr]));
          }
        } catch {}
        setRuntimeUsedCodes((prev) => (prev.includes(cleanPromoErr) ? prev : [...prev, cleanPromoErr]));
        setPromo("");
      }
      setError(`Đặt phòng chưa thành công: ${errorMsg}`);
      return;
    }

    const booking: Booking = {
      id: generatedId,
      userEmail: user.email,
      hotelSlug: String(hotel.id),
      hotelName: hotel.name,
      roomName: selections
        .map((selection) => `${selection.roomNameVi} × ${selection.quantity}`)
        .join("; "),
      roomSelections: selections,
      services,
      feeLines,
      checkIn: firstCheckIn,
      checkOut: lastCheckOut,
      nights: Math.max(
        ...selections.flatMap((selection) =>
          selectionStays(selection).map((stay) => stay.nights),
        ),
      ),
      rooms: roomCount,
      roomPrice: selections.reduce(
        (sum, selection) =>
          sum +
          selectionStays(selection).reduce(
            (staySum, stay) =>
              staySum + (stay.nightlyPrice || selection.nightlyPrice),
            0,
          ),
        0,
      ),
      roomTotal: roomSubtotal,
      vat,
      serviceFee,
      discount,
      total,
      paymentMethod:
        createdBookingStatus.toUpperCase() === "CONFIRMED" &&
        createdBookingAmount === 0
          ? "voucher"
          : payment,
      status:
        createdBookingStatus.toUpperCase() === "CONFIRMED"
          ? "confirmed"
          : "pending_payment",
      createdAt: new Date().toISOString(),
      guestName: name,
      phone,
      email,
      cccd,
      specialRequest: request,
      cancellationDeadline: cancellationDeadlineFor(firstCheckIn),
      cancellationPolicy: getCancellationPolicy(firstCheckIn).policy,
      holdUntil: new Date(Date.now() + paymentTimeoutMinutes * 60000).toISOString(),
      paymentTimeoutMinutes,
      arrivalTime,
      departureTime,
      extraGuestCharge,
    };
    saveBooking(booking);
    navigate(`/booking-success/${booking.id}`);
  };

  return (
    <main className="container py-12">
      <div className="mx-auto max-w-5xl">
        <BookingStepper
          currentStep={4}
          onStepClick={(step) => {
            if (step === 1) {
              navigate(`/hotels/${hotelId}?${params.toString()}`);
            } else if (step === 2) {
              const q = new URLSearchParams(params);
              q.set("step", "guest");
              navigate(`/hotels/${hotelId}/services?${q.toString()}`);
            } else if (step === 3) {
              const q = new URLSearchParams(params);
              q.set("step", "services");
              navigate(`/hotels/${hotelId}/services?${q.toString()}`);
            }
          }}
        />
        <p className="text-sm font-semibold uppercase tracking-[.16em] text-gold">
          {isEn ? "Step 4/5 · Promotions & Confirm Reservation" : "Bước 4/5 · Khuyến mãi & Xác nhận đặt phòng"}
        </p>
        <h1 className="mt-2 font-display text-4xl font-bold text-primary">
          {language === "vi" ? "Khuyến mãi & Xác nhận đặt phòng" : "Promotions & Confirm Booking"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {isEn
            ? `Apply a promo code or saved voucher, review your summary, and click Confirm Booking to hold your room for ${paymentTimeoutMinutes} minutes and proceed to Step 5 (Payment).`
            : `Áp dụng mã khuyến mãi hoặc voucher đã lưu, kiểm tra lại tóm tắt và bấm Xác nhận đặt phòng để giữ phòng ${paymentTimeoutMinutes} phút trước khi sang Bước 5 (Thanh toán).`}
        </p>

        <form
          onSubmit={submit}
          className="mt-8 grid gap-8 lg:grid-cols-[1fr_380px]"
        >
          <section className="space-y-6">
            {/* Tóm tắt thông tin khách hàng từ Bước 2 */}
            <div className="rounded-2xl border border-border bg-card p-6">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UserRound className="h-5 w-5 text-primary" />
                  <h2 className="font-display text-xl font-bold text-primary">
                    {isEn ? "Guest Information" : "Thông tin khách hàng"}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const q = new URLSearchParams(params);
                    q.set("step", "guest");
                    navigate(`/hotels/${hotelId}/services?${q.toString()}`);
                  }}
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  {isEn ? "Edit" : "Chỉnh sửa"}
                </button>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 text-sm">
                <div className="rounded-xl bg-secondary/40 px-3.5 py-2.5">
                  <span className="block text-[11px] text-muted-foreground">{isEn ? "Full Name" : "Họ và tên"}</span>
                  <strong className="text-primary">{name || "—"}</strong>
                </div>
                <div className="rounded-xl bg-secondary/40 px-3.5 py-2.5">
                  <span className="block text-[11px] text-muted-foreground">{isEn ? "Phone" : "Số điện thoại"}</span>
                  <strong className="text-primary">{phone || "—"}</strong>
                </div>
                <div className="rounded-xl bg-secondary/40 px-3.5 py-2.5">
                  <span className="block text-[11px] text-muted-foreground">Email</span>
                  <strong className="text-primary">{email || "—"}</strong>
                </div>
                <div className="rounded-xl bg-secondary/40 px-3.5 py-2.5">
                  <span className="block text-[11px] text-muted-foreground">{isEn ? "Citizen ID" : "Số CCCD / CMND"}</span>
                  <strong className="text-primary">{cccd || "—"}</strong>
                </div>
                {request && (
                  <div className="sm:col-span-2 rounded-xl bg-secondary/40 px-3.5 py-2.5">
                    <span className="block text-[11px] text-muted-foreground">{isEn ? "Special Requests" : "Yêu cầu đặc biệt"}</span>
                    <span className="text-foreground">{request}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Khuyến mãi (Bước 4) */}
            <div className="rounded-2xl border border-border bg-card p-6">
              <h2 className="font-display text-2xl font-bold text-primary">
                {isEn ? "Promotions & Vouchers" : "Khuyến mãi & Mã ưu đãi"}
              </h2>
              <p className="mt-1.5 text-sm text-muted-foreground">
                {isEn
                  ? `Enter a promo code or pick a saved voucher below. After clicking Confirm Booking, your room is held for ${paymentTimeoutMinutes} minutes and you will proceed to Step 5 (Payment).`
                  : `Nhập mã khuyến mãi hoặc chọn voucher đã lưu bên dưới. Sau khi bấm Xác nhận đặt phòng, hệ thống sẽ giữ phòng ${paymentTimeoutMinutes} phút và chuyển sang Bước 5 (Thanh toán).`}
              </p>

              <div className="mt-4 flex gap-2">
                <input
                  value={promo}
                  onChange={(event) => setPromo(event.target.value.toUpperCase().trim())}
                  placeholder={isEn ? "Enter promo code" : "Nhập mã khuyến mãi"}
                  className="h-11 w-full rounded-xl border border-input bg-background px-3.5 font-mono text-sm font-bold uppercase tracking-wider text-primary"
                />
                {promo && (
                  <button
                    type="button"
                    onClick={() => setPromo("")}
                    className="shrink-0 rounded-xl border border-input px-4 text-xs font-semibold text-muted-foreground hover:bg-secondary hover:text-primary"
                  >
                    {isEn ? "Clear" : "Bỏ chọn"}
                  </button>
                )}
              </div>

              {promo && promoAlreadyUsed && (
                <p className="mt-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 p-2.5 text-xs font-medium text-rose-700 dark:text-rose-300">
                  ✕ {isEn ? "You have already used this promo code on a previous booking. Each account may use it once." : "Bạn đã sử dụng mã ưu đãi này cho một đơn đặt phòng thành công trước đó. Mỗi tài khoản chỉ dùng 1 lần."}
                </p>
              )}
              {promo && !promoAlreadyUsed && !selectedPromo && (
                <p className="mt-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 p-2.5 text-xs font-medium text-rose-700 dark:text-rose-300">
                  ✕ {isEn ? "This promo code is invalid or no longer active." : "Mã ưu đãi không hợp lệ hoặc không còn hiệu lực."}
                </p>
              )}
              {promo && !promoAlreadyUsed && promoMinBookingFailed && (
                <p className="mt-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 p-2.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                  ⚠ {isEn
                    ? `This voucher requires a booking total ${isWelcomeVoucherSelected ? "greater than" : "of at least"} ${selectedPromo?.minBookingValue?.toLocaleString("en-US")}₫ (current: ${(roomSubtotal + extraGuestCharge + serviceTotal).toLocaleString("en-US")}₫).`
                    : `Mã ${selectedPromo?.code || matchedSavedPromo?.promotionCode || promo} yêu cầu tổng booking ${isWelcomeVoucherSelected ? "lớn hơn" : "từ"} ${selectedPromo?.minBookingValue?.toLocaleString("vi-VN")}đ (hiện tại: ${(roomSubtotal + extraGuestCharge + serviceTotal).toLocaleString("vi-VN")}đ).`}
                </p>
              )}
              {promo && selectedPromo && !promoAlreadyUsed && !promoMinBookingFailed && discount === 0 && (
                <p className="mt-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 p-2.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                  ⚠ Mã chưa đủ điều kiện cho đơn này (ví dụ: số đêm tối thiểu).
                </p>
              )}
              {promo && discount > 0 && (
                <p className="mt-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 p-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  ✓ Áp dụng thành công: giảm {formatVnd(discount)}
                </p>
              )}

              {savedPromotionItems.length > 0 && (
                <div className="mt-5">
                  <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {isEn ? `Saved Vouchers (${savedPromotionItems.length})` : `Ưu đãi đã lưu (${savedPromotionItems.length})`}
                  </p>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {savedPromotionItems.map((item) => {
                      const isSelected = promo.trim().toUpperCase() === item.code.trim().toUpperCase();
                      return (
                        <button
                          key={item.code}
                          type="button"
                          disabled={!item.applicable}
                          onClick={() => setPromo(isSelected ? "" : item.code)}
                          className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-left transition ${
                            !item.applicable
                              ? "border-border/60 bg-muted/40 opacity-50 grayscale-[35%] cursor-not-allowed"
                              : isSelected
                                ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                                : "border-amber-200 bg-amber-50/50 dark:bg-amber-950/50 hover:border-amber-400"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="font-mono text-xs font-bold text-primary truncate">{item.code}</p>
                            <p className="text-xs text-muted-foreground truncate">{item.name}</p>
                            {item.discountText && (
                              <span className="mt-0.5 inline-block text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                {item.discountText}
                              </span>
                            )}
                            {!item.applicable && item.reason && (
                              <p className="mt-0.5 text-[11px] font-medium text-rose-600/90 dark:text-rose-400/90 line-clamp-1">
                                • {item.reason}
                              </p>
                            )}
                          </div>
                          <span
                            className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                              !item.applicable
                                ? "bg-muted text-muted-foreground border border-border/60"
                                : isSelected
                                  ? discount > 0
                                    ? "bg-primary text-primary-foreground"
                                    : "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200"
                                  : "bg-card text-card-foreground border border-border text-primary"
                            }`}
                          >
                            {!item.applicable
                              ? item.disabledLabel || (isEn ? "Unavailable" : "Chưa đủ ĐK")
                              : isSelected
                                ? discount > 0
                                  ? (isEn ? "Applied" : "Đã áp dụng")
                                  : (isEn ? "Not eligible" : "Chưa đủ ĐK")
                                : (isEn ? "Apply" : "Áp dụng")}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            {error && (
              <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                {error}
              </p>
            )}
          </section>
          <BookingSummaryPanel
            hotelName={
              hotel?.name ||
              (hotelsLoading
                ? (isEn ? "Loading hotel…" : "Đang tải khách sạn…")
                : (isEn ? "Hotel" : "Khách sạn"))
            }
            selections={selections}
            arrivalTime={arrivalTime}
            departureTime={departureTime}
            onRemoveRoom={handleRemoveRoom}
            fallbackServices={services}
            totals={{
              subtotal: subtotalBeforeDiscount,
              commonFeeRows: commonFeeLines.map((fee) => ({
                label: fee.label,
                amount: fee.amount,
                detail: fee.detail,
              })),
              vatAndSystemFee: vat,
              discount,
              total,
            }}
            cta={
              <Button
                type="submit"
                disabled={paymentState === "processing"}
                className="w-full rounded-xl"
              >
                {paymentState === "processing"
                  ? (isEn ? "Processing..." : "Đang tạo đơn...")
                  : (isEn ? "Confirm Booking" : "Xác nhận đặt phòng")}
              </Button>
            }
          />
        </form>
      </div>
    </main>
  );
}
