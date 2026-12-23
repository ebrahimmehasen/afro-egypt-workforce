import { canAccess } from "@/lib/permissions";
import type { User } from "@/lib/types";

// The map the assistant uses to send a lost user to the right place (owner, 23 Dec 2026): every page by the name on
// screen, the words people actually use for it (Egyptian, short, misspelt), and the tabs and filters its address can
// open. Only what the pages really read from their address is listed here; a test holds every path to a real page.
// The list a user gets is cut to the pages that user may open, so a button never leads to a refusal.

export interface AppPage {
  path: string;
  title: string;
  /** What people call it or ask for, as typed: slang, short forms, common misspellings. */
  words: string[];
  tabs?: { value: string; title: string }[];
  /** Filters the address carries, with their allowed values. */
  params?: Record<string, string>;
  /** The page's own access rule, when it is not the plain path rule (a sub-page, a page for a few). */
  accessPath?: string;
}

export const APP_PAGES: AppPage[] = [
  { path: "/dashboard", title: "لوحة التحكم", words: ["الرئيسية", "الهوم", "home", "البداية", "الداشبورد", "ملخص النهارده"] },
  { path: "/employees", title: "الموظفين", words: ["العمال", "العمالة", "الناس", "ملف موظف", "بيانات موظف", "اضيف موظف", "موظف جديد", "تعيين", "الموظفيين", "موضفين"] },
  { path: "/employees/applications", title: "طلبات التوظيف", words: ["المتقدمين", "السي في", "cv", "طلبات الشغل", "التقديم"], params: { status: "new|reviewed|shortlisted|rejected|hired" } },
  { path: "/employees/jobs", title: "الوظائف المتاحة", words: ["الوظايف", "اعلان وظيفة", "شواغر"] },
  { path: "/employees/document-templates", title: "نماذج المستندات", words: ["نموذج", "قالب", "عقد", "شهادة"] },
  { path: "/employees/sms", title: "الرسائل النصية", words: ["sms", "رسالة", "ابعت رسالة"] },
  { path: "/departments", title: "الأقسام", words: ["القسم", "الاقسام", "الادارات", "مدير القسم"] },
  { path: "/shifts", title: "الورديات", words: ["الشيفتات", "الشيفت", "مواعيد الشغل", "الوردية", "جدول المواعيد"] },
  {
    path: "/attendance",
    title: "الحضور والانصراف",
    words: ["البصمة", "البصمات", "الحضور", "الغياب", "مين جه", "مين غاب", "التأخير", "اتأخر", "بصمة ناقصة", "الانصراف", "الحضوور"],
    tabs: [
      { value: "daily", title: "اليومي" },
      { value: "raw", title: "البصمات الخام" },
    ],
    params: { date: "yyyy-MM-dd", status: "present|late|absent|leave|missing_punch|early_leave|mission|excused_absence" },
  },
  {
    path: "/leaves",
    title: "الإجازات والأعذار",
    words: ["الاجازة", "اجازات", "إذن", "عذر", "رصيد الاجازات", "اجازة سنوية", "عارضة", "يوم بيوم", "الاجازه"],
    tabs: [
      { value: "list", title: "الطلبات" },
      { value: "days", title: "الأيام" },
    ],
  },
  { path: "/missions", title: "المأموريات", words: ["مأمورية", "ماموريه", "خروج شغل", "مشوار"] },
  { path: "/overtime", title: "الإضافي", words: ["الاوفر تايم", "overtime", "السهر", "الساعات الزيادة", "الاضافى"], params: { status: "pending|approved|rejected" } },
  { path: "/overtime/statement", title: "كشف الإضافي", words: ["كشف الاوفر", "كشف الإضافي الشهري", "اكسيل الاضافي"], params: { month: "yyyy-MM", from: "yyyy-MM-dd", to: "yyyy-MM-dd" }, accessPath: "/overtime" },
  {
    path: "/deductions",
    title: "الخصومات والجزاءات",
    words: ["الخصم", "خصومات", "جزاء", "الجزاءات", "السلف", "سلفة", "البدلات", "الخصوومات"],
    tabs: [
      { value: "deductions", title: "الخصومات" },
      { value: "allowances", title: "البدلات" },
    ],
    params: { month: "yyyy-MM" },
  },
  { path: "/bonuses", title: "المكافآت", words: ["مكافأة", "حافز", "بونص", "bonus"] },
  { path: "/payroll", title: "الرواتب", words: ["المرتبات", "المرتب", "القبض", "كشف المرتبات", "قسيمة", "الماهية", "الرواتب"], params: { period: "the pay period's id" } },
  {
    path: "/reports",
    title: "التقارير",
    words: ["تقرير", "التقارير", "احصائيات", "ريبورت"],
    tabs: [
      { value: "attendance", title: "الحضور" },
      { value: "overtime", title: "الإضافي" },
      { value: "deductions", title: "الخصومات" },
      { value: "payroll", title: "الرواتب" },
    ],
    params: { from: "yyyy-MM-dd", to: "yyyy-MM-dd" },
  },
  { path: "/workforce-cost", title: "تحليل تكلفة العمالة", words: ["تكلفة العمالة", "التكلفة", "بنصرف قد ايه"] },
  { path: "/audit-log", title: "سجل التعديلات", words: ["مين عدل", "مين غير", "السجل", "اللوج", "log"] },
  { path: "/users", title: "المستخدمون", words: ["الحسابات", "اكونت", "يوزر", "باسورد", "كلمة السر", "تسجيل دخول"] },
  { path: "/permissions", title: "الصلاحيات", words: ["صلاحية", "اديله صلاحية", "يشوف ايه", "الصلاحيات"] },
  { path: "/change-requests", title: "طلبات التعديل", words: ["موافقة", "طلبات مستنية", "اعتماد", "الموافقات"] },
  {
    path: "/requests",
    title: "الطلبات",
    words: ["طلب", "سلفة", "طلب سلفة", "طلب سهر", "الأذونات", "طلبات الشغل"],
    tabs: [
      { value: "work", title: "طلبات الشغل" },
      { value: "advances", title: "السلف" },
      { value: "permissions", title: "الأذونات" },
    ],
  },
  { path: "/biometric-device", title: "جهاز البصمة", words: ["الجهاز", "ماكينة البصمة", "zk", "الجهاز مش شغال"] },
  { path: "/settings", title: "الإعدادات", words: ["الاعدادات", "سيتنج", "settings", "قواعد المرتب", "نوع الراتب"] },
  { path: "/case-proof", title: "إثبات الحالة", words: ["اثبات حالة", "صور", "محضر"] },
  { path: "/evaluation", title: "الجريدز", words: ["التقييم", "الدرجات", "جريد", "grades"] },
  { path: "/notifications", title: "الإشعارات", words: ["التنبيهات", "الجرس", "notifications"] },
  { path: "/smart-assistant", title: "المساعد الذكي", words: ["المساعد", "الشات", "ai"] },
];

type UserLike = Pick<User, "role" | "permissions"> & Partial<Pick<User, "departmentIds" | "headAccess">>;

/** The pages this user may open, as the assistant sees them. */
export function pagesFor(user: UserLike): AppPage[] {
  return APP_PAGES.filter((p) => canAccess(user, p.accessPath ?? p.path));
}

/** A button the assistant wrote, as a link this user may follow, or null (unknown page, bad tab, or no access). */
export function checkButton(user: UserLike, href: string): string | null {
  const [path, query = ""] = href.trim().split("?");
  const page = APP_PAGES.find((p) => p.path === path);
  if (!page || !canAccess(user, page.accessPath ?? page.path)) return null;
  const sp = new URLSearchParams(query);
  for (const [k, v] of sp) {
    if (k === "tab") {
      if (!page.tabs?.some((t) => t.value === v)) return null;
    } else if (!page.params || !(k in page.params)) return null;
    else if (/\|/.test(page.params[k]) && !page.params[k].split("|").includes(v)) return null;
    else if (v.length > 40) return null;
  }
  return query ? `${path}?${sp.toString()}` : path;
}
