# Afro Egypt — Factory Workforce · شرح المشروع كامل (فرونت + باك)

> شرح تفصيلي للمشروع زي ما هو على فرع **`development`** (آخر تحديث: 2026-10-26، بعد إضافة الإذن المؤقت وإذن الانصراف المبكر وحسابهم من بصمات نص اليوم، وآخر commit قبله `35a84b7`).
> **مصدر الحقيقة هو الكود.** كل جزء هنا بيشاور على الملف اللي فيه التنفيذ، فلو حصل تعارض بين الوثيقة والكود، اللي في الكود هو الصح.
> الوثائق التانية في الريبو: `README.md` (التشغيل والنشر) · `PROJECT.md` (مرجع قديم، آخر تحديث له 2026-10-11) · `PLAN.md` / `PLAN-payroll-hr.md` (خطط المراحل) · `docs/DEMO-GUIDE.md` (سيناريو العرض).

---

## فهرس

1. [المشروع ده إيه؟](#1-المشروع-ده-إيه)
2. [التقنيات المستخدمة](#2-التقنيات-المستخدمة)
3. [هيكل الريبو](#3-هيكل-الريبو)
4. [المعمارية العامة: الطلب بيمشي إزاي](#4-المعمارية-العامة-الطلب-بيمشي-إزاي)
5. [الباك إند](#5-الباك-إند)
   - 5.1 قاعدة البيانات (Prisma / MySQL)
   - 5.2 المصادقة والجلسات
   - 5.3 الأدوار والصلاحيات والنطاق
   - 5.4 بوابة الموافقات `gate()` وطلبات التعديل
   - 5.5 سجل التدقيق
   - 5.6 طبقة القراءة (`getDb` / selectors)
   - 5.7 Server Actions (كل عمليات الكتابة)
   - 5.8 الـAPI Routes
   - 5.9 المحرّكات النقية (الحضور / الأجر / الرواتب / رصيد الإجازات)
   - 5.10 خط الخصومات والإضافي التلقائي وإعادة حساب الرواتب
   - 5.11 جهاز البصمة ZKTeco
   - 5.12 المستندات والإقرارات
   - 5.13 الإشعارات والتحديث اللحظي
   - 5.14 المساعد الذكي
6. [الفرونت إند](#6-الفرونت-إند)
   - 6.1 الـLayouts والـShell
   - 6.2 الصفحات صفحة صفحة
   - 6.3 المكوّنات (components)
   - 6.4 التدويل (عربي/إنجليزي)
   - 6.5 النماذج والـfeedback
   - 6.6 التحميل والـSkeletons والتصميم
7. [قواعد العمل (لائحة الشركة) بالتفصيل](#7-قواعد-العمل-لائحة-الشركة-بالتفصيل)
8. [سيناريوهات كاملة من أولها لآخرها](#8-سيناريوهات-كاملة-من-أولها-لآخرها)
9. [الاختبارات](#9-الاختبارات)
10. [التشغيل المحلي والنشر](#10-التشغيل-المحلي-والنشر)
11. [الفروع وسير العمل](#11-الفروع-وسير-العمل)
12. [قرارات مهمة وملاحظات مفتوحة](#12-قرارات-مهمة-وملاحظات-مفتوحة)
13. [قاموس مصطلحات](#13-قاموس-مصطلحات)

---

## 1. المشروع ده إيه؟

**Afro Egypt — Factory Workforce** نظام لإدارة العمالة والحضور والرواتب لمصنع أثاث في مصر (**Afro Egypt**)، من تطوير **404 Legends**. شغّال فعلًا في الإنتاج على سيرفر الشركة، ومش ديمو.

بيعمل الحاجات دي:

| المجال | بيعمل إيه |
|---|---|
| **الموظفين** | ملف كامل لكل موظف: بيانات شخصية، القسم، نوع الأجر، مواعيد العمل، مستندات التعيين، الإقرارات الموقّعة، والأرشفة |
| **الحضور** | بيستقبل البصمات من جهاز ZKTeco (لحظيًا، أو بالسحب، أو بالـpush) وبيحسب الحضور اليومي (حاضر/متأخر/غايب/بصمة ناقصة…) |
| **الإجازات** | طلبات إجازة وأعذار، اعتماد من HR أو الأدمن، **رصيد إجازة سنوية** محسوب تلقائيًا |
| **الإضافي والخصومات** | بيتحسبوا **تلقائيًا** من الحضور حسب لائحة الشركة، وكمان فيه إدخال يدوي (جزاءات، سلف، بدلات) |
| **الرواتب** | فترات رواتب (مسودة ← محسوبة ← معتمدة ← مقفولة)، كشف مرتب قابل للطباعة، وتصدير Excel |
| **الطلبات** | طلبات "سهر" أو أي طلب تاني للعمال، والسلف (الأدمن أو HR بيوافقوا عليها)، و**الإذن**: الموظف بيطلبه لنفسه، والأدمن بس هو اللي بيوافق أو يرفض، وHR بيتابع بس |
| **المكافآت** | مدير النظام بيعملها وبتتضاف على مرتب شهرها على طول. الموارد البشرية بيعملوها وبتستنى موافقة مدير النظام، ومن غير موافقته مابتدخلش أي حساب |
| **الرقابة** | صلاحيات دقيقة لكل صفحة، نطاق أقسام لكل حساب، موافقات على التعديلات، وسجل تدقيق لكل تغيير حساس |
| **التقارير** | تقارير حضور/إضافي/خصومات/رواتب، تحليل تكلفة العمالة، وكشف إضافي شهري |

**اللغة:** الواجهة الأساسية عربي (RTL) وفيه إنجليزي، والتبديل بينهم لحظي. الأرقام دايمًا بالأرقام اللاتينية حتى في العربي (`ar-EG-u-nu-latn`).

---

## 2. التقنيات المستخدمة

| الطبقة | الأداة | الملاحظات |
|---|---|---|
| Framework | **Next.js 15** (App Router) | Server Components + Server Actions، `output: "standalone"` |
| اللغة | TypeScript 5 + React 18 | |
| قاعدة البيانات | **MySQL 8** عبر **Prisma 6** | السيرفر الحي شغّال على MariaDB |
| الستايل | Tailwind CSS 3 + `tailwindcss-animate` | خط **Cairo** من Google Fonts |
| مكوّنات الواجهة | **shadcn/ui** (فوق Radix UI) | الملفات في `src/components/ui` |
| الأيقونات | `lucide-react` | |
| الرسوم البيانية | `recharts` | في الداشبورد |
| الإشعارات المنبثقة | `sonner` | |
| النماذج | `react-hook-form` + `zod` 4 | Zod مستخدم كمان في التحقق على السيرفر |
| التواريخ | `date-fns` 4 | |
| المصادقة | `bcryptjs` + كوكي موقّع HMAC | مفيش NextAuth، المصادقة مكتوبة يدوي |
| جهاز البصمة | `node-zklib` | TCP مباشر لجهاز ZKTeco |
| الصور | `sharp` | صور مصغّرة webp |
| Excel | `xlsx` (SheetJS) | |
| الاختبارات | **Vitest** 3 | |
| المساعد الذكي | Claude CLI بحساب Claude المسجّل على السيرفر، عبر خدمة محلية | اختياري |

**السكربتات (`package.json`):**

| الأمر | بيعمل إيه |
|---|---|
| `npm run dev` | سيرفر التطوير |
| `npm run build` / `npm start` | بناء الإنتاج وتشغيله |
| `npm run lint` | ESLint (`next lint`) |
| `npm test` / `npm run test:watch` | Vitest |
| `npm run db:migrate` | `prisma migrate dev` |
| `npm run db:deploy` | `prisma migrate deploy` |
| `npm run db:seed` | seed الإنتاج (`prisma/seed-prod.ts`) |
| `npm run db:seed:sample` | بيانات تجريبية كاملة (`prisma/seed-sample.ts`) |
| `npm run db:reset` / `db:studio` | reset للقاعدة / Prisma Studio |
| `postinstall` | `prisma generate` بيشتغل تلقائي بعد التثبيت |

---

## 3. هيكل الريبو

```
afro-egypt-workforce/
├── .github/workflows/deploy.yml   ← CI/CD: أي push على main بينشر على السيرفر الحي
├── Dockerfile                     ← بناء متعدد المراحل (standalone)
├── next.config.mjs                ← standalone + node-zklib كـ external package
├── tailwind.config.ts, postcss.config.mjs, components.json (shadcn)
├── vitest.config.mjs, tsconfig.json, .eslintrc.json
├── .env.example                   ← متغيرات البيئة كلها مشروحة
├── prisma/
│   ├── schema.prisma              ← نموذج البيانات كامل
│   ├── migrations/                ← 32 migration (من 2026-09-02 لـ 2026-10-24)
│   ├── seed-prod.ts               ← هيكل فاضي + أدمن واحد
│   └── seed-sample.ts             ← 50 موظف وهمي + ~13 يوم تاريخ + 4 حسابات
├── scripts/repair-failed-migration.mjs   ← بيصلّح migration معيّن لو علّق (بيتشغّل في الـCI)
├── public/brand/                  ← لوجو الشركة
├── storage/uploads/               ← (مش في git) مستندات الموظفين، برّه public عمدًا
├── src/
│   ├── middleware.ts              ← توجيه UX (مش أمان حقيقي)
│   ├── app/
│   │   ├── layout.tsx             ← الـroot layout: الخط، اللغة، الاتجاه، تشغيل مستمع الجهاز
│   │   ├── page.tsx               ← بيوجّه لـ /dashboard
│   │   ├── login/                 ← صفحة الدخول
│   │   ├── payslip/[recordId]/    ← كشف المرتب (برّه الـshell عشان الطباعة)
│   │   ├── (app)/                 ← كل الصفحات المحمية (layout بيفرض الجلسة)
│   │   └── api/                   ← punch · events · notifications · employees files · exports
│   ├── components/                ← ui (shadcn) · layout · shared · skeletons · مجلد لكل وحدة
│   ├── hooks/use-action-feedback.ts
│   └── lib/
│       ├── actions/               ← Server Actions (كل الكتابة) — 23 ملف
│       ├── assistant/             ← المساعد الذكي
│       ├── i18n/                  ← القاموس والترجمة
│       ├── *-engine.ts            ← محرّكات حساب نقية
│       └── … (خدمات، قراءة، صلاحيات، نطاق، تدقيق، جهاز…)
└── tests/                         ← 47 ملف Vitest
```

---

## 4. المعمارية العامة: الطلب بيمشي إزاي

### 4.1 الصورة الكبيرة

```mermaid
flowchart LR
  subgraph Browser
    UI[React Client Components<br/>forms · tables · dialogs]
    SSE[LiveRefresh<br/>EventSource /api/events]
  end
  subgraph "Next.js server (process واحد)"
    MW[middleware.ts<br/>توجيه UX]
    RSC[Server Components<br/>pages في app/(app)]
    SA[Server Actions<br/>src/lib/actions/*]
    API[API Routes<br/>src/app/api/*]
    ENG[محرّكات نقية<br/>attendance/pay/payroll/leave]
    RT[مستمع الجهاز اللحظي<br/>+ مزامنة كل 10 دقايق]
    BUS[(EventEmitter<br/>events.ts)]
  end
  DB[(MySQL / Prisma)]
  FS[(storage/uploads)]
  ZK[[جهاز ZKTeco<br/>TCP 4370]]
  AI[[خدمة المساعد المحلية<br/>Claude CLI · اختياري]]

  UI -->|navigation| MW --> RSC
  UI -->|form submit| SA
  RSC -->|getDb + scope| DB
  SA -->|gate + recordChange| DB
  SA --> ENG
  RSC --> ENG
  API --> DB
  API --> FS
  RT <--> ZK
  RT --> DB
  DB -. كل كتابة .-> BUS --> API --> SSE --> UI
  SA --> AI
  AI -. أدوات قراءة فقط .-> API
```

### 4.2 المبادئ اللي المشروع مبني عليها

1. **المحرّكات النقية منفصلة عن الـI/O.** حساب الحضور والأجر والرواتب ورصيد الإجازات موجود في دوال نقية (`attendance-engine.ts`، `pay-engine.ts`، `pay-rules.ts`، `payroll-engine.ts`، `leave-balance.ts`) من غير قاعدة بيانات ولا ساعة، ومغطّاة باختبارات.
2. **قناة صلاحية واحدة للصفحات:** كل صفحة محمية بتنادي `requireAccess(path)` (`src/lib/auth.ts`)، اللي بتتحقق من توقيع الجلسة ومن صلاحية المسار. الـmiddleware بيعمل توجيه سريع للمستخدم بس، ومش هو اللي بيفرض الأمان.
3. **قناة كتابة واحدة:** أي كتابة ممكن يعملها حساب إداري بتعدّي على `gate()` (`src/lib/change-requests.ts`)، اللي بتقرّر هل التعديل يتنفّذ فورًا ولا يستنى موافقة.
4. **قناة تدقيق واحدة:** الدالة `recordChange` / `recordChangeAs` (`src/lib/audit.ts`) بتكتب التغيير وسطر التدقيق جوّا transaction واحدة، فيا الاتنين يتسجّلوا يا مفيش حاجة تتسجّل.
5. **القراءة مقصورة على نطاق المستخدم:** `Scope` (`src/lib/scope.ts`) بيتبعت كأول باراميتر إجباري لكل selector، فمستحيل حد ينسى يقصر القراءة.
6. **الفلوس أرقام صحيحة (`Int`) بالجنيه**، والمحرّكات بتقرّب لأقرب جنيه.
7. **`AttendanceLog` بيتكتب فيه بس (append-only)**: البصمة الخام عمرها ما بتتعدّل ولا تتمسح.
8. **الحذف ناعم (`deletedAt`)** على Employee / Department / Shift / PayType / WorkSchedule. الموظف نفسه مابيتمسحش، بيتأرشف.
9. **الحالة المشتركة على `globalThis`**: مستمع الجهاز، طابور المزامنة، وناقل الأحداث، لأن Next ممكن يجمّع نفس الموديول في أكتر من bundle.

---

## 5. الباك إند

### 5.1 قاعدة البيانات (`prisma/schema.prisma`)

#### الجداول الأساسية

| الجدول | الغرض | أهم الحقول |
|---|---|---|
| `User` | حسابات الدخول | `email` (فريد)، `passwordHash` (bcrypt)، `role`، `permissions` (JSON array)، `directEdit`، `departmentIds` (JSON)، `employeeId` (ربط بموظف)، `active`، `lastLoginAt` |
| `Department` | الأقسام | `name`، `managerId` (رئيس القسم = موظف حقيقي)، `deletedAt` |
| `DepartmentNumberSequence` | عدّاد أرقام الموظفين لكل كود قسم | `code` (PK)، `lastValue` |
| `Shift` | الوردية القديمة (لسه مطلوبة كـFK على الموظف والحضور) | `startTime`، `endTime`، `gracePeriodMinutes`، `workDays` |
| `Employee` | الموظف | شرحه تحت |
| `PayType` | نوع الأجر وقواعده (كلها قابلة للتعديل من `/settings`) | `basis` (monthly/daily)، `dayDivisor`، المضاعفات (ومنها `permissionOverrunMultiplier` للزيادة عن الإذن، الافتراضي 2)، قاعدة الخميس، جدول الغياب… |
| `WorkSchedule` | مواعيد العمل ("الورديات" في الواجهة) | `startTime`، `endTime`، `overtimeStart` |
| `Device` | أجهزة البصمة (للـpush) | `apiKeyHash` |
| `AttendanceLog` | **البصمات الخام** (append-only) | `employeeId`، `deviceUserId`، `timestamp`، `punchType` (in/out)، `source` (biometric/manual_correction/simulated)، `rawPayload` |
| `DailyAttendance` | الحضور المحسوب، صف واحد لكل موظف في اليوم | فريد `(employeeId, date)`، `actualIn/Out`، `lateMinutes`، `earlyLeaveMinutes`، `overtimeMinutes`، `status`، بيانات التصحيح |
| `Leave` | الإجازات والأعذار | `type`، `from/to`، `reason` (اختياري، بيتخزن `""`)، `status`، و`startTime` (`"HH:mm"`) و`durationMinutes` للإذن بس (nullable: الإذن القديم من غيرهم بيفضل "إذن لباقي اليوم") |
| `Overtime` | الإضافات (إضافي، جمعة، إجازة رسمية، وقت الخميس) | `kind`، `hours`، `hourlyRate`، `amount`، `autoGenerated`، `systemKey` (فريد)، `originalHours/Amount`، `editedBy/At`، `voidedBy/At` |
| `Deduction` | الخصومات والجزاءات | `type`، `amount`، `reason`، `autoGenerated`، `systemKey`، `originalAmount`، `voidedAt` |
| `Allowance` | البدلات والمكافآت | `type`، `monthly` (متكرر) أو `effectiveYear/Month` (مكافأة لمرة واحدة) |
| `BonusRequest` | المكافآت وقرارها | `amount`، `year/month` (شهر الصرف)، `status`، `requestedBy`، `decidedBy/At`، `allowanceId` (صف `Allowance` من نوع `bonus` بيتعمل وقت الموافقة بس) |
| `PayrollPeriod` | فترة رواتب | فريد `(year, month)`، `status`: draft → calculated → approved → closed |
| `PayrollRecord` | سطر راتب موظف في فترة | الأساسي، البدلات، الإضافي، الإجمالي، تفصيل الخصومات، الصافي، `paidDaysCount` و`dailyRateApplied` (لليومي) |
| `EmployeeDocument` | مستندات التعيين | `type` (enum)، `fileUrl` (مفتاح تخزين خاص)، `mimeType`، `uploadedBy` |
| `EmployeeAcknowledgment` | الإقرارات الموقّعة | فريد `(employeeId, key)`، `label` |
| `AssistantMessage` | محادثات المساعد الذكي لكل مستخدم | `role`، `content` |
| `AuditLogEntry` | سجل التدقيق | `userName`، `action`، `module`، `oldValue`، `newValue`، `reason`، `timestamp` |
| `ChangeRequest` | طلبات التعديل المعلّقة / المنفّذة مباشرة | `actionKey`، `payload` (JSON)، `summary`، `status`، `direct` |
| `Holiday` | الإجازات الرسمية | `name`، `from/to` (ممكن تكون أكتر من يوم زي العيد) |
| `WorkRequest` | طلبات "سهر" وغيرها (أحدث جدول، 2026-10-24) | `type` (late_work/other)، `date`، `fromTime/toTime`، `details`، `employeeIds` (JSON)، `status`، `decidedBy/At`، `decisionNote` |

**جداول الإعدادات** (كل واحد فيها صف واحد بـ `id = "singleton"`): `CompanySettings`، `AttendanceSettings` (منها `weeklyOffDays = "5"` يعني الجمعة)، `PayrollSettings` (منها `payPeriodStartDay = 26`)، و`BiometricDeviceSettings` (`ip`، `port = 4370`، `commPassword`).

#### الـEnums المهمة
- `Role`: `admin` · `hr` · `supervisor` · `employee` · `staff`
- `EmployeeStatus`: `active` · `on_leave` · `terminated`
- `SalaryType`: `monthly` · `daily`
- `AttendanceStatus`: `present` · `late` · `absent` · `leave` · `mission` · `excused_absence` · `early_leave` · `missing_punch`
- `LeaveType`: `annual` · `casual` · `sick` · `unpaid` · `mission` · `permission` · `excused_absence`
- `DeductionType`: `late` · `absence` · `early_leave` · `permission` · `unauthorized_exit` · `penalty` · `advance` · `admin_deduction` · `other` · `permission_overrun` (الزيادة عن الإذن المؤقت)
- `AllowanceType`: `transport` · `meal` · `fixed` · `incentive` · `bonus`
- `EmployeeDocumentType`: 16 نوع (بطاقة، ميلاد، فيش، مؤهل، كعب عمل، CV، رخصة قيادة، تجنيد…)

#### جدول `Employee` بالتفصيل
- **`employeeNumber`**: فريد، بصيغة `<كود القسم>-<تسلسل>` زي `ACC-001`، وبيتولّد ذرّيًا من `DepartmentNumberSequence` بـ `INSERT … ON DUPLICATE KEY UPDATE … LAST_INSERT_ID()` (`src/lib/employee-number.ts`). ده الرقم اللي بيظهر في الواجهة والـURL (`/employees/ACC-001`)، والـ`id` الداخلي مابيظهرش أبدًا.
  - **لو الموظف اتنقل لقسم تاني بياخد رقم جديد** من تسلسل القسم الجديد، في نفس الـtransaction بتاعة التعديل. الأرقام اللي اتسابت مابتترجعش تاني أبدًا.
  - أكواد الأقسام في `src/lib/department-codes.ts` (`الإنتاج → PROD`، `الحسابات → ACC`، `غير محدد → TBD`…).
- **الأجر:** `payTypeId`، `salaryType`، `basicSalary` (الراتب الشهري كامل)، `dailyRate` (أجر اليوم لليومي)، `dailyWorkingHours`، و`overtimeEligible` (مفتاح "له إضافي").
- **مواعيد العمل:** `workScheduleId` أو أوقات مخصّصة (`customWorkStart/End/OvertimeStart`).
- **الجهاز:** `biometricDeviceUserId` (فريد) و`biometricLinkedAt`.
- **الحالة:** `status`، `terminatedAt`، `archivedAt`.
- **بيانات شخصية:** `nationalId` (فريد)، `phone`، `address`، `qualification`، `militaryStatus`، `gender`، `isDriver`. كلها nullable في القاعدة عشان الـmigration تعدّي على الصفوف القديمة، والفورم هو اللي بيفرضها.
- **المطلوبات:** `requiredDocuments` و`requiredAcknowledgments` (لو `null` يبقى الموظف ماشي على القايمة الافتراضية المحسوبة).

#### الـMigrations
34 فولدر (33 migration + `migration_lock.toml`). أي migration فيها تغيير ممكن يبوّظ بيانات موجودة بتتكتب يدوي على خطوات (مثال: `employee_number_step1_add_nullable` بعدها `step2_lock_not_null_unique`). آخر واحدة `20261026120000_timed_permissions` (إضافة بس: `PayType.permissionOverrunMultiplier DOUBLE DEFAULT 2`، و`Leave.startTime` / `durationMinutes` nullable، وقيمة `permission_overrun` في enum `Deduction.type`).

---

### 5.2 المصادقة والجلسات

| الملف | الدور |
|---|---|
| `src/lib/session.ts` | `encodeSession` / `decodeSession`: الكوكي شكله `base64url(json).base64url(HMAC-SHA256)` بالمفتاح `SESSION_SECRET` (لازم ≥16 حرف وإلا التطبيق يرمي خطأ). المقارنة بـ `timingSafeEqual`. البيانات **موقّعة بس مش مشفّرة**، فمينفعش يتحط فيها أسرار. |
| `src/lib/auth.ts` | `getSession()` · `requireSession()` (لو مفيش جلسة يحوّل لـ `/login`) · **`requireAccess(path)`** (الجلسة + `canAccess`، ولو مش مسموح يحوّل لـ `/dashboard`) · `setSessionCookie` (httpOnly، `sameSite=lax`، و`secure` في الإنتاج إلا لو `SECURE_COOKIES=false`، ومدتها 8 ساعات) |
| `src/lib/actions/auth.ts` | `loginAction` (bcrypt، بيتأكد إن الحساب `active`، وبيحدّث `lastLoginAt`) و`logoutAction` |
| `src/middleware.ts` | بيقرا الكوكي **من غير ما يتحقق من التوقيع**، وده للتوجيه بس: اللي مش مسجّل يروح `/login`، واللي مسجّل وفتح `/login` يروح `/dashboard`، والمسار الممنوع يروح `/dashboard`. الـmiddleware مابيشتغلش على `/api` ولا الملفات الثابتة. |

> **مهم:** الأمان الحقيقي في `requireAccess` جوّا كل صفحة وفي فحوصات كل action/route، مش في الـmiddleware.

---

### 5.3 الأدوار والصلاحيات والنطاق

#### الأدوار
- **`admin`**: يقدر يعمل كل حاجة، وهو الوحيد اللي بيدير المستخدمين والصلاحيات وبيوافق على طلبات التعديل العامة.
- **`employee`**: خدمة ذاتية. بيشوف بياناته بس (الداشبورد، حضوره، إجازاته، كشف مرتبه) ويقدر يقدّم طلب إجازة لنفسه.
- **`hr` / `supervisor` / `staff`** (اسمهم "اداري" في الواجهة): صلاحياتهم بتتحدّد بقايمة يحطها الأدمن واحدة واحدة.
  - **الحساب اللي مالوش ولا صلاحية بيتعامل كخدمة ذاتية** (`isSelfService`)، زي الموظف بالظبط.
  - **النطاق:** `departmentIds`. لو فاضية يبقى شايف الشركة كلها، ولو فيها أقسام يبقى شايف موظفين الأقسام دي بس.

#### الصلاحيات القابلة للمنح (`PERMISSION_DEFS` في `src/lib/permissions.ts`)

| المفتاح | الصفحة |
|---|---|
| `employees` | `/employees` |
| `departments` | `/departments` |
| `shifts` | `/shifts` |
| `attendance` | `/attendance` |
| `leaves` | `/leaves` |
| `overtime` | `/overtime` (ومعاها `/overtime/statement`) |
| `deductions` | `/deductions` (ومعاها البدلات) |
| `payroll` | `/payroll` |
| `reports` | `/reports` |
| `workforce_cost` | `/workforce-cost` |
| `audit_log` | `/audit-log` |
| `settings` | `/settings` |
| `biometric_device` | `/biometric-device` |
| `requests` | `/requests` |

**الصفحات اللي ماينفعش تتمنح لحد (للأدمن بس):** `/users` و`/permissions` و`/change-requests`. الاستثناء الوحيد إن HR اللي بيوافق على الإجازات أو الخصومات بيفتح `/change-requests`، وبيشوف فيها **الطلبات دي بس**.

#### الدوال المساعدة

| الدالة | بترجع إيه |
|---|---|
| `isSelfService(user)` | الموظف، أو الإداري اللي مالوش صلاحيات |
| `hasPermission(user, key)` | الأدمن دايمًا `true`، والخدمة الذاتية دايمًا `false` |
| `allowedNavPaths(user)` | الروابط اللي تظهر في القايمة الجانبية |
| `canAccess(user, path)` | هل المسار (أو أي مسار تحته) مسموح |
| `actionPermission(actionKey)` | الصلاحية المطلوبة لأي كتابة حسب أول جزء من مفتاحها (`employees.update` محتاجة `employees`، و`allowances.*` محتاجة `deductions`، و`biometric.*` محتاجة `biometric_device`) |
| `HR_APPROVALS` | `leaves.decide` ← `leaves`، و`deductions.create` ← `deductions` |
| `canApprove(user, perm)` | الأدمن، أو حساب دوره `hr` ومعاه الصلاحية دي |
| `canReviewRequest` / `reviewsRequests` | مين يراجع أي نوع طلب |
| `canManageEmployeeFiles` | الأدمن، أو `hr` ومعاه `employees`. المشرف **ماينفعش** حتى لو معاه الصلاحية |
| `canUseAssistant` | محتاج صلاحية `employees` |
| `canUseBiometricDevice` | محتاج صلاحية `biometric_device` |

#### النطاق (`src/lib/scope.ts`)
```ts
type Scope = { all: true } | { all: false; ids: ReadonlySet<string> };
```
- `viewerScope(user, employees)`: الأدمن شايف الكل. الخدمة الذاتية شايفة نفسها بس. الإداري شايف الكل لو `departmentIds` فاضية، وإلا موظفين أقسامه بس.
- `inScope` · `employeesInScope` · `rowsInScope` · `scopedSnapshot` (بيقصر كل جداول الـStore مرة واحدة).
- `canViewEmployee(user, id)`: نفس القاعدة لموظف واحد من غير ما يحمّل كل الموظفين، ومستخدمة في الـAPI routes والـactions.
- `canLinkDeviceEmployee`: صلاحية الجهاز + الموظف يكون جوّا النطاق.
- **صفحة موظف خارج النطاق بترجع 404.**

#### الرتب في الهيكل الوظيفي (من 23 ديسمبر 2026، `src/lib/org-rank.ts`)
الرتبة جنب الدور ومش بديل عنه: الدور بيحدد نوع الحساب، والرتبة بتحدد مين فوق مين في إدارة الصلاحيات وفي الشجرة.

| الرتبة (`OrgRank`) | مين عليها دلوقتي |
|---|---|
| `owner`: مالك المصنع | كل حسابات `admin`. أي أدمن مالك دايمًا، حتى لو المخزّن غير كده (`rankOf`) |
| `executive`: المدير التنفيذي | خانة احتياطية فاضية |
| `department_manager`: مدير القسم | فاضية. مدير القسم الجديد بيقعد في `Department.managerId` فوق مشرفين قسمه |
| `department_supervisor`: مشرف القسم | سامح (التنجيد) وحسن (الدهانات)، ومكانهم جدول `DepartmentSupervisor`، مش `managerId` |
| `employee`: موظف | باقي الحسابات |

- **الـmigration** `20261223160000_org_structure` حطّ الرتب من الأدوار، ونقل مشرفي الأقسام من `managerId` لـ `DepartmentSupervisor`، وساب خانة المدير فاضية.
- **الحساب الجديد** بياخد رتبته من دوره (`rankForRole`). المالك بس اللي يغيّر الرتبة، من صفحة المستخدم.
- **الشجرة:** `/employees/org-chart` (زرار «الهيكل الوظيفي» في صفحة الموظفين).
  - البنا في `buildOrgChart` (`src/lib/org-chart.ts`): الملّاك، وبعدهم المدير التنفيذي، وبعدهم كل قسم فيه مديره ومشرفينه وموظفينه.
  - الخانة الفاضية بتظهر «شاغر»، والموظف اللي قسمه مش موجود بيظهر في «غير محدد».
  - الكروت من غير أي مرتب.
  - المشاهد اللي نطاقه أقسام معينة بيشوف أقسامه بس. القائد اللي برّه نطاقه بيظهر بالاسم بس، من غير لينك.
  - البحث بيتجاهل فرق الحروف (أ/ا، ة/ه، ى/ي). وفيها تكبير وتصغير، وسحب، وفتح وقفل الأقسام، ومناسبة للموبايل.

#### الصلاحيات المتدرجة
- **مين يدير صلاحيات مين:** المالك والمدير التنفيذي ومدير القسم بس (`managesPermissions`). وده بشرط يكون أعلى رتبة من الشخص التاني (`canManageAccount`).
  - ماحدش يعدّل لنفسه، ولا لحد في نفس رتبته أو أعلى منه، ولا لمالك.
  - صلاحيات المالك ثابتة.
- **ماحدش يدّي حاجة مش معاه** (`grantableKeys`). غير المالك بيغيّر صفحات الصلاحيات بس. النطاق وصلاحيات رئيس القسم والتعديل المباشر وإنشاء الحسابات للمالك بس.
- **مين ادّى إيه:** كل صلاحية بتتسجّل مع اللي ادّاها في `User.permissionGrants`.
  - لما صلاحية تتسحب من حد، بتتسحب كمان من كل اللي هو ادّاها لهم، وكل اللي هم ادّوها لهم بعد كده (`cascadeRevoke`).
  - قبل الحفظ بيظهر تأكيد فيه أسماء الناس دول.
  - كل سحب بيتسجّل في سجل التدقيق.

#### إخفاء رواتب الموظفين
- **مكان الإعداد:** المالك بيحدده للرتبة كلها (`OrgRankSetting.hidePay`، في آخر صفحة `/users`) أو لشخص معيّن (`User.hidePay` من صفحة المستخدم: إخفاء أو إظهار أو «حسب الرتبة»).
  - إعداد الشخص بيغلب إعداد الرتبة (`resolvePayHidden`).
  - المالك عمره ما يتخفى عنه حاجة، وماحدش يقدر يشيل الإخفاء عن نفسه.
- **التطبيق في الباك إند:** `getSession` بيقرا الرتبة والإخفاء من قاعدة البيانات مع كل طلب، وبيحطهم في `user.payHidden`. وبعد كده:
  - `hasPermission` بيرفض `payroll` و`workforce_cost`، يعني الصفحة والتصدير يرجعوا 403 أو redirect.
  - `viewerScope` بيرجّع `flags.pay = false`، وده بيقفل كشف المرتب والأعمدة.
  - `employeeFieldVisibility(...).showPay` بيبقى `false`.
  - الإضافي بيظهر من غير سعر ومن غير مبلغ، وكشف الإضافي بيتقفل.
  - التقارير وتقرير القسم بيشيلوا أقسام الخصومات والرواتب والتكلفة والمبالغ.
  - المكافآت بتتقفل.
- **مرتبك أنت:** الإخفاء بيغطي مرتبات الناس التانية بس. الموظف بيفضل شايف مرتبه وكشف مرتبه.
- **المساعد الذكي:** للأدمن بس، والأدمن مالك، فعمره ما بيتخفى عنه. لو المساعد اتفتح لرتب تانية بعدين، لازم أدواته تحترم `payHidden`.

---

### 5.4 بوابة الموافقات `gate()` وطلبات التعديل

`src/lib/change-requests.ts` هي **نقطة العبور الوحيدة** لأي كتابة ممكن يعملها حساب إداري:

```mermaid
flowchart TD
  A[Server Action بيتحقق من البيانات بـ zod] --> G{gate}
  G -->|مفيش جلسة| E1[انتهت الجلسة]
  G -->|admin| X[apply فورًا]
  G -->|خدمة ذاتية| E2[غير مسموح]
  G -->|مالوش صلاحية الصفحة| E2
  G -->|طلب من HR_APPROVALS وهو يقدر يوافق<br/>يعني HR بصلاحية leaves/deductions| X
  G -->|directEdit + مش حذف + مش HR_APPROVALS| D[apply فورًا + ChangeRequest<br/>status=approved, direct=true]
  G -->|غير كده| P[ChangeRequest pending<br/>payload + summary قديم←جديد]
  P -->|الأدمن أو HR بيوافق من /change-requests| AP[approveChangeRequest<br/>بيشغّل applyXxx باسم صاحب الطلب]
  P -->|رفض| R[rejected — مفيش حاجة بتتطبّق]
```

- كل action مقسومة لجزئين: `createX(prev, formData)` بتتحقق وتنادي `gate`، و`applyCreateX(payload, actorName)` اللي بتكتب فعلًا. الجزء التاني بيعيد الفحوصات تاني، لأن الموافقة ممكن تيجي بعد ما الدنيا اتغيّرت.
- **الحذف دايمًا محتاج موافقة**، حتى لو الحساب معاه `directEdit`.
- **قرار الإجازة وإضافة خصم** مايوافقش عليهم غير الأدمن أو HR (اللي معاه الصلاحية دي). حتى `directEdit` مابيعدّيهمش. المشرف يقدر يقدّم الطلب بس مايقدرش يقرّر.
- `src/lib/actions/change-requests.ts`: فيها `approveChangeRequest` (بتختار دالة الـapply المناسبة حسب `actionKey`) و`rejectChangeRequest`.
- `src/lib/i18n/payload-labels.ts`: بتحوّل الـpayload لنص مفهوم في شاشة المراجعة.

---

### 5.5 سجل التدقيق (`src/lib/audit.ts`)

- `recordChange(entry, write)`: بتجيب اسم المستخدم من الجلسة، وتنفّذ `write(tx)` وتكتب صف في `AuditLogEntry` جوّا `prisma.$transaction` واحدة.
- `recordChangeAs(name, entry, write)`: نفس الفكرة بس من غير جلسة، ومستخدمة في تطبيق الموافقات (باسم صاحب الطلب) وفي المهام الخلفية (باسم "النظام").
- `writeAudit(tx, …)`: بتكتب صف تدقيق جوّا transaction شغّالة أصلًا.
- صفحة `/audit-log` بتعرض آخر 200 صف.

---

### 5.6 طبقة القراءة

| الملف | الدور |
|---|---|
| `src/lib/prisma.ts` | PrismaClient متغلّف بـ extension: **أي عملية كتابة** (create/update/delete…) بتنادي `notifyDataChanged()` عشان يحصل تحديث لحظي. وفيه نوع `TransactionClient` |
| `src/lib/data.ts` | `getDb()`: بيحمّل **snapshot كامل** للجداول الأساسية بشكل `Store` مرة لكل request. ده قرار مقصود عشان البساطة، والحجم الحالي مستحمله. الجداول الكبيرة اللي بيتكتب فيها بس (`AttendanceLog` و`AuditLogEntry`) مش داخلة فيه |
| `src/lib/store.ts` / `types.ts` | أنواع الـStore والكيانات بالشكل اللي بيتبعت للواجهة |
| `src/lib/serialize.ts` | بيحوّل صفوف Prisma لأنواع الواجهة (التواريخ تبقى ISO، و`dayStr` بترجع `yyyy-MM-dd`) |
| `src/lib/selectors.ts` | read models للداشبورد والتقارير، **وأول باراميتر فيها `Scope`**. وفيه `departmentWorkforceCost` (تكلفة قسم واحد)، ودي القاعدة الوحيدة لحساب التكلفة، وبيستخدمها `/workforce-cost` وتقرير القسم |
| `src/lib/department-report.ts` | **تقرير القسم:** `departmentReport(scope, user, departmentId, range, locale)` بيرجّع `null` (يعني 404) لو القسم مش موجود أو محذوف أو برّه أقسام الحساب. والدالة النقية `buildDepartmentReport` بتعيد استخدام `attendanceSummary`، وصفوف الغياب المسجّلة، و`annualLeaveBalance`/`requestDays`، و`buildOvertimeStatement`، و`departmentWorkforceCost`، وقاعدة "أوراق ناقصة". وكل قسم في التقرير بيظهر حسب صلاحيته (`reportSections`). الصفحة والتصدير بيستخدموه الاتنين |
| `src/lib/department-report-range.ts` | فترات التقرير (`week` · `current` · `previous`) و`reportRangeDates`، وده ملف آمن يتستورد في الـclient |
| `src/lib/department-report-export.ts` | `buildDepartmentReportWorkbook`: دالة نقية بتبني ملف Excel للتقرير، شيت لكل قسم مسموح، بلغة الواجهة، وRTL في العربي |
| `src/lib/pay-context.ts` | `loadPayContext()`: بيحمّل أنواع الأجر وجداول الدوام والإجازات الرسمية والإعدادات. وفيه `rulesFor` و`scheduleFor` و`kindOf` و`effectiveShift` |
| `src/lib/work-schedules.ts` | `loadScheduleRows()`: قايمة مواعيد العمل مع الموظفين اللي عليها (`/shifts` و`/settings` بيقروا نفس القايمة) |
| `src/lib/entry-context.ts` | بيضيف لكل صف إضافي/خصم القسم ونوع الأجر وحضور اليوم ده، عشان ديالوج التفاصيل |
| `src/lib/day-pay-view.ts` | عرض "أجر اليوم" في ملف الموظف |
| `src/lib/leave-days.ts` | بيقرا الإجازة الأسبوعية والإجازات الرسمية ويرجّع `kindOf` لرصيد الإجازات. وفيه `loadBalanceInputs` |
| `src/lib/overtime-statement-data.ts` | بيانات كشف الإضافي مقصورة على نطاق المستخدم |

---

### 5.7 Server Actions (`src/lib/actions/*`): كل عمليات الكتابة

كل action بيرجّع `ActionState = { success?, error?, message?, fields? }` (`src/hooks/use-action-feedback.ts`).

| الملف | الدوال | ملاحظات |
|---|---|---|
| `auth.ts` | `loginAction` · `logoutAction` | |
| `employees.ts` | `createEmployee` · `updateEmployee` · `archiveEmployee` · `unarchiveEmployee` | **مفيش حذف موظف، فيه أرشفة بس.** تغيير القسم بيدّي رقم جديد. لو الحالة اتغيّرت لـ`terminated` بيقفل حساب الدخول المرتبط (`active=false`) **ويفك ربط جهاز البصمة** في نفس الـtransaction. تعديل الأدمن بيتاخد زي ما اتكتب من غير فرض للفورمات |
| `departments.ts` | create / update / delete | رئيس القسم لازم يكون موظف |
| `shifts.ts` | `createShift` · `updateShift` | الورديات القديمة |
| `pay-settings.ts` | `savePayType` · `updatePayTypeRule` · `deletePayType` · `saveWorkSchedule` · `deleteWorkSchedule` · `saveGeneralPaySettings` | أي تغيير بيشغّل `refreshPayCalculations()` في الخلفية. حذف مواعيد عمل عليها موظفين بيترفض ويقول أساميهم |
| `holidays.ts` | `addHoliday` · `deleteHoliday` | |
| `settings.ts` | `updateCompanySettings` · `updateAttendanceSettings` · `updatePayrollSettings` | |
| `attendance.ts` | `correctAttendance` · `addManualAttendance` | الحضور اليدوي بيضيف بصمتين (`manual_correction`) ويمشي في **نفس** خط الحساب. وبعدها `scheduleAttendanceEffects()` |
| `leaves.ts` | `createLeave` · `createPermissionRequest` · `decideLeave` · `updateLeave` · `deleteLeave` | الإجازة السنوية بتتحقق من الرصيد. **الإذن** مابيتقدّمش من `createLeave`؛ بيتقدّم من `/requests` عن طريق `createPermissionRequest`، وقراره للأدمن بس ومرة واحدة. بيتقدّم ليوم واحد بوقت خروج ومدة بالدقيقة، وبيتحقق (`checkTimedPermission` في `permission-request.ts`): المدة أكبر من صفر، ووقت الخروج جوّا دوام الموظف في اليوم ده (بقاعدة الخميس)، ومفيش إذن تاني متداخل، واليوم مش إجازة أسبوعية ولا رسمية، ومش تبع شهر معتمد أو مقفول. ونفس الفحوصات بتتعاد وقت الاعتماد (`applyDecideLeave`). القرار بيعيد حساب الأيام وبيشغّل الخصومات. الحذف للأدمن بس ومن غير `gate`. **التعديل** (`updateLeave`: النوع والأيام والسبب) للأدمن أو HR اللي معاه `leaves`، ومابيغيّرش الحالة، وبيعدّي على نفس فحوصات التقديم (`leaveRulesCheck`) والمهلة محسوبة من يوم التقديم، ومابتتراجعش لسنوية بدايتها ماتقدّمتش. المعتمدة بيتعاد حساب أيامها اللي اتغيّرت بس، ومايتغيّرش يوم في شهر رواتب مقفول. الإذن والمرفوض مابيتعدّلوش |
| `overtime.ts` | `createOvertime` · `decideOvertime` · `updateOvertime` · `deleteOvertime` | الإدخال اليدوي محتاج صلاحية `overtime` والموظف يكون `overtimeEligible`، **حتى للأدمن**. التعديل بيحتفظ بالقيم الأصلية. حذف صف النظام بيعلّمه `voidedAt` |
| `deductions.ts` | `createDeduction` · `updateDeduction` · `deleteDeduction` | الموظف لازم يكون جوّا النطاق. بعد أي تغيير بيعيد حساب الرواتب المحسوبة (`payrollChanged`) |
| `allowances.ts` | `createAllowance` · `deleteAllowance` | البدلات المتكررة بس؛ إضافة المكافأة من `bonus-requests.ts`. `deleteAllowance` بيحذف المكافأة كمان، إلا لو شهرها مقفول |
| `bonus-requests.ts` | `createBonus` · `decideBonus` | الأدمن: معتمدة على طول. HR: معلّقة لحد قرار الأدمن حتى لو عنده `directEdit` (مابتعدّيش على `gate`). ممنوعة لشهر معتمد أو مقفول. الموافقة بتعمل صف `Allowance` واحد، والقرار محمي من السباق |
| `payroll.ts` | `openPayrollPeriod` · `calculatePayroll` · `approvePayrollPeriod` · `closePayrollPeriod` | الحساب نفسه في `payroll-recalc.ts` |
| `work-requests.ts` | `createWorkRequest` · `decideWorkRequest` | سجل بس، مابيأثّرش على الحضور ولا الأجر. القرار محمي من السباق بـ `updateMany where status=pending` |
| `users.ts` | `createUser` · `updateUser` · `deleteUser` · `resetUserPassword` | للأدمن بس. الأدمن مايقدرش يقفل حسابه على نفسه |
| `permissions.ts` | `updateUserPermissions` | الصلاحيات و`directEdit` و`departmentIds` |
| `change-requests.ts` | `approveChangeRequest` · `rejectChangeRequest` | |
| `biometric-device.ts` | اختبار الاتصال، تحديث الإعدادات، حذف مستخدم/بصمة من الجهاز، تسجيل بصمة، إعادة تشغيل، تفعيل/تعطيل، تعديل الاسم، **ربط/فك ربط موظف**، مسح سجل الجهاز، حالة الاتصال اللحظي، مزامنة يدوية، إيقاف/استئناف | الربط بيعمل backfill للتاريخ |
| `device-users.ts` | `getDeviceUserNamesAction` | أسماء مستخدمي الجهاز لقايمة الموظفين، وبتتجاب بعد ما الصفحة تظهر |
| `employee-documents.ts` / `employee-acknowledgments.ts` | `setDocumentRequired` / `setAcknowledgmentRequired` | تخصيص قايمة المطلوب لموظف معيّن |
| `assistant.ts` | `loadAssistantHistory` · `clearAssistantHistory` | |
| `locale.ts` | `setLocale` | كوكي اللغة |

---

### 5.8 الـAPI Routes (`src/app/api`)

الـmiddleware مابيشتغلش على `/api`، فكل route بيتحقق من الجلسة والصلاحية بنفسه.

| Route | Method | الوظيفة | الحماية |
|---|---|---|---|
| `/api/punch` | POST | استقبال بصمة من جهاز (push). Body فيه: `{deviceUserId, timestamp?, punchType?, deviceId?}`. لو `punchType` مش موجود بيستنتجه | هيدر `X-Punch-Key` = `PUNCH_API_KEY` |
| `/api/events` | GET | **SSE**: بيبعت `data: changed` عند أي كتابة و`ping` كل 25 ثانية | الجلسة |
| `/api/notifications` | GET | بيانات جرس الإشعارات | الجلسة |
| `/api/employees/[id]/documents` | GET / POST / DELETE | عرض المستند (`?docId=`، وفيه `?thumb=1` لصورة مصغّرة 96×96 webp)، ورفع (multipart: `file` و`type`)، وحذف | الجلسة + `canViewEmployee` للعرض، و`canManageEmployeeFiles` للرفع والحذف. المسار الفعلي للملف بيتقري من القاعدة |
| `/api/employees/[id]/acknowledgments` | GET / POST / DELETE | نفس الكلام للإقرارات (`?key=`، و`key=new` مع `label` لخانة مخصّصة) | نفس الحماية |
| `/api/payroll/export` | GET `?period=` | ملف **"تفاصيل المرتبات"** xlsx (`payroll-details-YYYY-MM.xlsx`) | `requireAccess("/payroll")` + صلاحية `payroll` + النطاق |
| `/api/overtime/statement/export` | GET `?month=&from=&to=` | ملف **"كشف الإضافي"** xlsx | صلاحية `overtime` + النطاق. لو مفيش بيانات مابيطلعش ملف |
| `/api/departments/[id]/report/export` | GET `?range=week\|current\|previous` | ملف **تقرير القسم** xlsx (`department-report-<CODE>-<from>_<to>.xlsx`)، شيت لكل قسم في التقرير المستخدم معاه صلاحيته | الجلسة (401)، وصلاحية `departments` (403)، والقسم موجود ومش محذوف وجوّا أقسام الحساب (404). ولو مفيش موظفين في النطاق يرجّع 404 |

---

### 5.9 المحرّكات النقية

#### أ. محرّك الحضور (`src/lib/attendance-engine.ts`)
- `getShiftWindow` و`shiftDaysForPunch`: بيحدّدوا البصمة تبع أنهي يوم وردية، جوّا **نافذة ±6 ساعات** (`PUNCH_WINDOW_MS`)، وبيدعموا الوردية اللي بتعدّي نص الليل.
- `computeDailyAttendance` / `computeFromActuals`: أول بصمة دخول وآخر بصمة خروج، وبعدها يحسب التأخير بعد فترة السماح، والانصراف المبكر، والإضافي، والحالة.
- الحالات: `present` · `late` · `early_leave` · `missing_punch` (بصمة واحدة) · `leave` · `mission` · `excused_absence` · `absent`.
- `withOpenShift`: لو الموظف عامل بصمة واحدة ولسه ورديته ماخلصتش (+4 ساعات سماح) بيتعرض **حاضر** مش "بصمة ناقصة".
- **الخروج في نص اليوم** في ملف نقي لوحده: **`src/lib/mid-day-exits.ts`** (`analyzeMidDay`). المحرّك ده مابيغيّرش `computeDailyAttendance`، اللي لسه بياخد أول وآخر بصمة. البصمات اللي بين أول دخول وآخر خروج بتتقسم أزواج حسب الترتيب الزمني (خروج ← رجوع)، من غير الاعتماد على `punchType`. والبصمة المكرّرة جوّا `DUPLICATE_PUNCH_MS` (دقيقتين) بتتحسب واحدة، والبصمات اليدوية (`manual_correction`) مابتتقريش كخروج. كل فترة بتترابط بالإذن المعتمد اللي وقتها بيلمسه (الأقرب لوقت الخروج)، والمؤقت بيتستخدم مرة واحدة. والعدد الفردي في النص بيبقى `missingPunch`، ومفيش خصم على الخروج لحد ما HR يراجع. واليوم اللي HR صحّحه بيتقري بالدخول والخروج بتوعه بس. و`permissionKind`: لو الإذن بيخلص قبل نهاية الدوام يبقى **مؤقت**، ولو بيخلص معاها أو بعدها يبقى **انصراف مبكر**. ولو اليوم لسه شغّال والموظف خارج بإذن مؤقت مدته ماخلصتش، `outOnPermission` بيتعرض "خارج بإذن".
- **الغياب:** `absenceCandidates` بيشتغل بس على الموظف اللي ليه بصمة مربوطة، و**من `ABSENCE_TRACKING_FROM = 2026-09-21`** ومن تاريخ الربط، ومن غير الجمعة والإجازات الرسمية (`isWorkday`).
- `attendanceSummary` و`matchesAttendanceStatusFilter` للفلاتر.

#### ب. محرّك الأجر اليومي (`src/lib/pay-engine.ts`)
**مفيش ولا رقم ثابت في الكود**، كل القواعد جاية من `PayTypeRules` (صف في جدول `PayType`).
- `resolveSchedule`: ترتيب أولوية مواعيد الموظف هو **الأوقات المخصّصة ← جدول الدوام (WorkSchedule) ← أوقات نوع الأجر ← الوردية القديمة**.
- `dayTimes`: بيطبّق **قاعدة الخميس** (اليوم يخلص بدري، والوقت لحد بداية الإضافي يتحسب "وقت الخميس").
- `dayRate`: لليومي بيرجّع `dailyRate`، وغير كده `basicSalary / dayDivisor`. و`hourlyRate` = أجر اليوم ÷ ساعات اليوم.
- `countedOvertimeMinutes`: حد أدنى (30 دقيقة من معاد الانصراف) وبعدين الوقت كله بالدقيقة (خطوة 1). مثال: الانصراف 4:30، قعد لـ5:30 = ساعة، لـ6:00 = ساعة ونص، لـ4:50 = ولا حاجة.
- **`computeDayPay`** بيرجّع بنود اليوم:
  - **يوم إجازة أسبوعية أو رسمية:** كل ساعة شغل بتتحسب بالمضاعف (`friday` / `holiday`)، ومفيش أي خصم.
  - **يوم عمل:** `late` (دقائق بعد السماح × `lateMultiplier`)، `permission` أو `unauthorized_exit` (الوقت اللي فاته في آخر اليوم)، `thursday_extra`، و`overtime`.
  - **الخروج في نص اليوم والإذن اللي له وقت** (`midDay` اختياري في `DayPayInput`، ولو مش موجود اليوم بيتحسب زي الأول بالظبط): مدة الإذن (مؤقت أو انصراف مبكر) بتتجمع مع "إذن لباقي اليوم" في بند `permission` × `permissionMultiplier`؛ والزيادة عن الإذن المؤقت بعد السماح في بند `permission_overrun` × `permissionOverrunMultiplier`؛ والخروج بدون إذن في نص اليوم (وقبل بداية الإذن، والباقي بعد إذن مؤقت مارجعش منه) بيتجمع مع خروج آخر اليوم في بند `unauthorized_exit` × `unauthorizedExitMultiplier`. **كل دقيقة بتقع في بند واحد بس**، والسماح هو نفسه `graceMinutes` بتاع الصبح وبنفس الطريقة (الدقائق اللي بعده بس). **والإضافي مابيتأثّرش خالص**: بيتحسب من آخر بصمة بس.
  - **"له إضافي" مقفول:** مفيش أي إضافة (لا إضافي ولا جمعة ولا إجازة رسمية ولا خميس)، لكن التأخير والانصراف المبكر بيتخصموا عادي. ولو الخانة اتقفلت لموظف كان ليه إضافي قبل كده، الصفوف القديمة بتتشال بأثر رجعي (§5.10).
  - **بصمة واحدة:** مابيتحسبش ليها لا أجر ولا خصم، لحد ما HR يراجعها.
- `absenceDaysCharged`: المأمورية والإذن القصير ببلاش. الإجازة المعتمدة اللي اتطلبت قبلها بـ `leaveNoticeHours` (48 ساعة) تتخصم `permittedAbsenceDays` (يوم). وأي غياب تاني يتخصم `unpermittedAbsenceDays` (يومين).
- `dayKind`: بيحدّد اليوم إجازة رسمية ولا إجازة أسبوعية ولا يوم عمل.

#### ج. قواعد فترة الأجر (`src/lib/pay-rules.ts`)
- `payPeriodRange(year, month, startDay)`: لو البداية 26، يبقى شهر "أكتوبر" من 26 سبتمبر لـ 25 أكتوبر. ولو البداية 1 يبقى شهر تقويمي عادي.
- `payPeriodOf(day)`: اليوم ده تبع أنهي شهر محاسبي.
- `payday`: يوم الصرف هو أول الشهر اللي بعده.
- `dailyPaidDays`: الأيام اللي بيتدفع فيها لليومي هي أيام الشغل (`present/late/early_leave/missing_punch/mission`)، ومعاها (من تاريخ بدء تتبّع الغياب) أيام الغياب والإجازة والعذر، لأنها بتتحمّل عن طريق خصم الغياب، فمش هتتخصم مرتين. الجمعة والإجازة الرسمية مش يوم مدفوع لليومي، والشغل فيهم بيتحسب بالساعة.

#### د. محرّك الرواتب (`src/lib/payroll-engine.ts`)
```
الأساسي  = شهري: basicSalary   |   يومي: paidDays × dayRate
الإجمالي = الأساسي + البدلات + الإضافي المعتمد + الحوافز + المكافآت
الخصومات = (late + permission_overrun) + absence + (early_leave + permission + unauthorized_exit) + penalty + advance + (admin_deduction + other)
الصافي   = الإجمالي − الخصومات
```
كل الخصومات جاية من جدول `Deduction`، فاللي ظاهر في صفحة الخصومات هو بالظبط اللي بيتخصم في كشف المرتب. الزيادة عن الإذن بتتجمع في `lateDeduction`، وبتظهر بسطر لوحده باسمها في تفصيل الحساب وكشف المرتب (`payrollBreakdownRows` بيطلّعها من خصم التأخير)، وفي ملف "تفاصيل المرتبات" في عمود "منها زيادة عن الإذن" جنب عمود التأخير (عمود التأخير لسه شايل المجموع، عشان الأعمدة تفضل تجمع الإجمالي).

> **العرض:** في كشف المرتب و`/payroll` الإضافي بيظهر **في سطر لوحده بعد الإجمالي** (الإجمالي المعروض = gross − overtime)، وده تغيير في العرض بس، والصافي هو هو.

#### هـ. رصيد الإجازة السنوية (`src/lib/leave-balance.ts`)
- نقي، **ومفيش رصيد متخزّن**. بيتحسب في كل قراءة من تاريخ التعيين والإجازات وأيام الغياب.
- الحساب بـ **ربع يوم** كوحدة صحيحة (`UNITS_PER_DAY = 4`، والاستحقاق الشهري بعد أول سنة `7` وحدات يعني 1.75 يوم)، عشان 12 شهر يطلعوا 21 يوم بالظبط من غير أخطاء كسور.
- الاستحقاق حسب قانون العمل 14 لسنة 2025 (`accruedUnits`): يوم ما الموظف يكمّل **6 شهور** بينزله **15 يوم** مرة واحدة لآخر ديسمبر من نفس السنة، ومن أول يناير اللي بعدها **21 يوم** في السنة (1.75 أول كل شهر). اللي بلغ 50 سنة (من الرقم القومي) أو أمضى 10 سنين من تاريخ التعيين له **30 يوم** في السنة (وفي أول سنة بنسبة شهور الخدمة، ومش أقل من 15). والرصيد **بيتصفّر أول يناير**. الأرقام كلها في `PayrollSettings`، والعارضة 7 أيام من ضمن الرصيد ومش أكتر من يومين ورا بعض، واللي يعدّي أي حد منهم بيترفض (مفتاح `casualCapEnabled`، مفتوح افتراضيًا).
- **أي يوم غياب** (غياب من غير إجازة، أو إجازة معتمدة سنوية/عارضة/مرضي/بدون أجر/عذر) بياخد يوم كامل من الرصيد الأول، الأقدم فالأقدم. ولما الرصيد يخلص، اليوم بيتخصم من الأجر بجدول الغياب.
- الجمعة اللي **في نص** الإجازة بتتحسب (من الخميس للسبت = 3 أيام)، أما الجمعة اللي على طرف الإجازة والإجازات الرسمية فمابيتحسبوش.
- `checkAnnualLeaveRequest` بيرفض الطلب في الحالات دي: أيام مش صحيحة، أو الفترة كلها إجازات، أو الموظف لسه ماكمّلش 6 شهور، أو الإجازة بتعدّي سنة، أو الطلب جه قبل الإجازة بأقل من 48 ساعة. **أما لو الطلب أكبر من الرصيد فبيتقبل**، والرسالة بتوضّح كام يوم من الرصيد وكام من الأجر.

#### و. الأرشفة وترتيب القوائم (`src/lib/employee-order.ts`)
- `terminatedLast`: اللي انتهت خدمتهم بيتحطوا في آخر القوائم.
- `isArchived`: لازم الموظف يكون `terminated`، وكمان يا اتأرشف يدوي (`archivedAt`) يا عدّى **30 يوم** من `terminatedAt`. ده بيتحسب وقت القراءة، فمش محتاج أي job.
- `canArchive` و`deviceLinkClearOnTermination`.

#### ز. كشف الإضافي (`src/lib/overtime-statement.ts`)
- الفترة الافتراضية من **21 الشهر اللي فات لـ 20 الشهر ده** (`OVERTIME_PAYDAY = 20`).
- بيقسم الإضافي لأنواع: `overtime` · `friday` · `holiday` · `thursday_extra` · `manual`. وبيحسب المعتمد بس، والمحذوف (voided) مش داخل.

---

### 5.10 خط الخصومات والإضافي التلقائي وإعادة حساب الرواتب

ده أهم خط شغل في الباك إند:

```mermaid
sequenceDiagram
  participant ZK as جهاز البصمة
  participant RT as attendance-realtime / sync
  participant IN as attendance-ingest
  participant SV as attendance-service
  participant EF as attendance-effects (طابور واحد)
  participant DD as attendance-deductions
  participant PR as payroll-recalc

  ZK->>RT: بصمة (لحظي) أو سحب السجل
  RT->>IN: ingestOneRecord
  IN->>IN: يربط deviceUserId بالموظف، يشيل التكرار، يستنتج in/out
  IN->>SV: AttendanceLog (append) + recalculateDailyAttendance
  SV->>SV: upsert DailyAttendance (employeeId, date)
  Note over EF: كل 10 دقايق (حتى لو الجهاز مقفول)<br/>وبعد 30 ثانية من التشغيل<br/>وبعد قرار إجازة / تصحيح / حضور يدوي / خصم يدوي
  EF->>DD: postAttendanceDeductions()
  DD->>DD: آخر 70 يوم منتهية (من غير الشهور المعتمدة/المقفولة)<br/>systemEntriesFor لكل يوم + leaveCharges للرصيد<br/>planSystemRows: create / update / void
  DD-->>EF: created / updated / removed
  EF->>PR: لو حصل تغيير: recalculateOpenPayrollPeriods()
  PR->>PR: يعيد بناء PayrollRecord للفترات المحسوبة بس (مش المعتمدة)
```

**تفاصيل مهمة:**
- كل صف بيعمله النظام ليه **`systemKey = employeeId|date|type`** (فريد)، ده اللي بيضمن إن نفس الصف مايتكتبش مرتين.
- **لو صف النظام اتعدّل يدوي**، النظام بيسيبه زي ما هو وماعادش يحسبه تاني. والقيمة الأصلية بتفضل محفوظة في `originalAmount` / `originalHours`.
- **لو صف النظام اتحذف**، بيتعلّم `voidedAt` بدل ما يتمسح، عشان النظام مايرجعش يكتبه تاني.
- **قفل "له إضافي" بيسري بأثر رجعي** (`applyOvertimeEligibility` في `actions/employees.ts`، والقرار في الدالتين النقيتين `ineligibleOvertimeVoids` / `eligibleOvertimeRestores` في `attendance-deductions.ts`): جوّا نفس transaction تعديل الموظف، **كل** إضافات الموظف في الأيام المفتوحة بتتعمل void (`voidedBy = "النظام — له إضافي مقفول"`)، بأي نوع، تلقائي أو يدوي، معدّل أو لأ، معتمد أو معلّق، والقيم الأصلية بتفضل زي ما هي. وبيتكتب سطر تدقيق فيه العدد والمبلغ، وبعدها `scheduleAttendanceEffects({ payrollChanged: true })` عشان الرواتب المحسوبة تتعاد. الأيام اللي تبع شهر معتمد أو مقفول مابتتلمسش. ولو التعديل جه عن طريق طلب معلّق، ده بيحصل وقت الموافقة بس.
- **فتح "له إضافي" تاني:** الصفوف **التلقائية** اللي اتشالت بسبب قفل الخانة (في الأيام المفتوحة) بيتشال منها الـvoid وعلامة التعديل، فخط الترحيل العادي يرجع يحسبها. أما الصفوف اليدوية، واللي اتشال بإيد حد، فمابترجعش.
- **الخروج في نص اليوم:** `postAttendanceDeductions` بيقرا كمان `AttendanceLog` للفترة والأذونات المعتمدة اللي ليها وقت (`isTimedPermission` / `timedPermissions`)، ويبعتهم لـ`systemEntriesFor`. **صف واحد لكل نوع في اليوم** (`…|permission`، و`…|unauthorized_exit`، و`…|permission_overrun`) بمجموع الدقائق، والسبب بيفصّل كل فترة (مفصولة بـ` | `). ولو اليوم مفيهوش خروج في النص ولا إذن له وقت، السبب بيتكتب بنفس النص القديم بالظبط، عشان الصفوف الموجودة ماتتغيّرش.
- أسباب الخصم بتتكتب **بالعربي وفيها المعادلة**، مثلًا: `تأخير 9.83 دقيقة × 1.5 = 14.75 دقيقة خصم`، و`إذن 60 دقيقة — خرج 11:02 ورجع 11:50 = 48 دقيقة × 1 = 48 دقيقة خصم`، و`زيادة عن الإذن 18 دقيقة × 2 = 36 دقيقة خصم — إذن 60 دقيقة، خرج 11:02 ورجع 12:20 = 78 دقيقة`، و`خروج بدون إذن — 13:10 ← 13:40 = 30 دقيقة × 1.5 = 45 دقيقة خصم`. القايمة بتعرض أول كلمة بس (`deduction-reason.ts`)، والنص كامل بيظهر في ديالوج التفاصيل.
- `lockedDayCheck`: أي يوم تبع شهر محاسبي **معتمد أو مقفول** مابيتلمسش.
- `refreshPayCalculations()` (`pay-refresh.ts`): بعد تغيير إعدادات الأجر بيعيد حساب الحضور للأيام المفتوحة، وبعدها يعيد ترحيل الخصومات. بيشتغل في الخلفية، ولو حصل تغيير وهو شغّال بيعمل لفّة كمان.
- `calculatePeriodRecords` (`payroll-recalc.ts`): نفس الحساب اللي بيعمله زرار "حساب الرواتب"، جوّا `$transaction`، وبيعيد قراية حالة الفترة جوّاها عشان مايكتبش فوق فترة اتعتمدت في نفس اللحظة.

---

### 5.11 جهاز البصمة ZKTeco

| الملف | الدور |
|---|---|
| `src/lib/zk-device.ts` | التعامل مع الجهاز عن طريق `node-zklib`: الاتصال (مهلة 4 ثواني)، المستخدمين، السجل، تسجيل البصمة، إعادة التشغيل… **للسيرفر بس**. الإعدادات بتتقري من `BiometricDeviceSettings` |
| `src/lib/attendance-realtime.ts` | **المسار الأساسي**: مستمع دايم (`CMD_REG_EVENT`)، وبيعمل catch-up بعد كل إعادة اتصال، و**شبكة أمان كل 10 دقايق** |
| `src/lib/attendance-sync.ts` | **السحب**: بيقرا سجل الجهاز كله ويكتب الجديد بس. آمن لو اتنادى أكتر من مرة أو بالتوازي |
| `src/lib/attendance-ingest.ts` | الجزء الخاص بقاعدة البيانات من الإدخال، ومشترك بين السحب واللحظي (ربط، شيل تكرار، استنتاج in/out، إعادة حساب) |
| `src/app/api/punch/route.ts` | **الـpush** (الجهاز نفسه لازم يتظبط إنه يبعت، والمشروع حاليًا مش بيظبطه) |
| `src/lib/device-resilience.ts` | طابور بيشغّل عملية واحدة بس على الجهاز في نفس الوقت، وإعادة اتصال بتأخير متصاعد (5، 10، 20، وبعدين كل 30 ثانية)، وحالة اتصال صادقة (مابيقولش "منفصل" غير لما محاولة اتصال تفشل فعلًا أو يفضل واقع أكتر من فترة السماح) |
| `src/lib/device-link.ts` | المنطق اللي بيحدّد عمود "جهاز البصمة" في قايمة الموظفين |
| `src/lib/startup.ts` | بيشغّل المستمع **مرة واحدة لكل process** من الـroot layout، **ومابيشغّلوش** وقت `next build` ولا على Vercel |

**الربط بين مستخدم الجهاز والموظف** بيتعمل من `/biometric-device/users/[uid]` (مش من فورم الموظف). الربط بيعمل backfill لكل تاريخ البصمات وبيحفظ `biometricLinkedAt`، وفك الربط بيمسح التاريخ المرتبط. ولو الموظف انتهت خدمته الربط بيتفك تلقائي.

---

### 5.12 المستندات والإقرارات

- **المستندات** مبنية على نموذج الشركة **HR-F-04 "فهرس ملف الخدمة"** (`src/lib/documents.ts`):
  - **مطلوبة للكل:** CV، شهادة ميلاد، المؤهل، الفيش الجنائي، كعب العمل، صورة شخصية، البطاقة، استمارة طلب التوظيف، استمارة التأمينات.
  - **مشروطة:** شهادة التجنيد (للذكور)، رخصة القيادة (للسواقين).
  - **اختيارية:** شهادة صحية، شهادة خبرة، عقد عمل، لائحة، أخرى.
  - النوع الواحد ممكن يتحط فيه أكتر من ملف، وقايمة المطلوب ممكن تتخصّص لكل موظف.
- **الإقرارات** (`src/lib/acknowledgments.ts`): المطلوب منها إقرار صحة عنوان، عقد العمل، إقرار استلام عمل، اللائحة الداخلية، وإقرار استلام عربية (للسواق). وفيه خانات مخصّصة (`custom-<id>`). كلها رفع بس، من غير توليد أو طباعة.
- **التخزين** (`src/lib/document-storage.ts`): الملفات في `storage/uploads/employees/<id>/…` **برّه `public/`**، ومابتتعرضش غير عن طريق الـAPI المحمي. الأنواع المسموحة JPEG / PNG / WebP / PDF، والحد الأقصى **8 MB**.
- **الصور المصغّرة** (`document-thumbnail.ts`): `?thumb=1` بيعمل webp 96×96 ويخزّنه جنب الملف الأصلي، وبيتمسح معاه.

---

### 5.13 الإشعارات والتحديث اللحظي

- **الجرس** (`src/lib/notifications.ts` و`/api/notifications`): الإشعارات بتتحسب من البيانات الحية ومفيش حاجة متخزّنة. فيها حاجات مستنية قرار المستخدم (إجازات أو إضافي معلّق في نطاقه، طلبات تعديل للأدمن أو HR، وطلبات العمل)، ونتايج طلباته هو في آخر 14 يوم.
- **التحديث اللحظي** (`src/lib/events.ts` و`/api/events` و`components/shared/live-refresh.tsx`): أي كتابة في Prisma بتبعت إشارة على EventEmitter، والـSSE بيبعتها لكل تاب مفتوح، والتاب بيعمل `router.refresh()`. ده شغّال **في الذاكرة جوّا process واحد**، فلو النشر بقى على أكتر من instance لازم يتحط مكانه Redis pub/sub.

---

### 5.14 المساعد الذكي (`src/lib/assistant/*`)

- مساعد **للقراءة بس**، **للأدمن فقط**، وله صفحة في القايمة الجانبية (`/smart-assistant`) وأيقونة في باقي الصفحات (`AssistantWidget` في `(app)/layout.tsx`، نفس المحادثة). `canUseAssistant` = `role === "admin"`، وبتتراجع في كل action وفي كل نداء أدوات، فأي حساب تاني مايقدرش يستخدمه حتى لو كلّم الخادم مباشرة.
- **كل أدمن له محادثته**: `AssistantMessage` بـ`userId`، والـrate limit والـbusy لكل مستخدم، وكل سؤال بيشغّل Claude CLI من الأول من غير جلسة محفوظة وبتوكن خاص بيه، فالمحادثات عمرها ما بتتخلط.
- `claude-bridge.ts`: عميل لخدمة المساعد (`assistant-bridge/`، خدمة Windows `AfroEgyptAssistant` على `127.0.0.1:4100`). من غير `ASSISTANT_BRIDGE_SECRET` أو لو الخدمة واقفة بيرد إنه "لسه متظبطش"، ومفيش حاجة تانية في النظام معتمدة عليه. مفيش اعتماد على أي مزوّد تاني.
- `assistant-bridge/`: `server.mjs` (الخدمة، بتشغّل الـCLI لكل سؤال بطابور قصير) · `bridge-core.mjs` (منطق نقي: سطر أوامر الـCLI، التحقق من الطلب، قراءة النتيجة) · `mcp-afro.mjs` (خادم أدوات MCP بيشغّله الـCLI) · `INSTRUCTIONS.md` (قواعد المساعد، بتتقرا مع كل سؤال) · `README.md` (التركيب).
- **لما وصف صور إثبات الحالة يفشل** (`case-proof/ai-incidents.ts`): زرار «محاولة مرة أخرى» لمدير النظام بس، وكل فشل وكل ضغطة بتتسجل سطر JSON في `storage/uploads/ai-incidents/incidents.jsonl` (الوقت والسبب والحل المقترح، من غير صور ولا أسماء). تسجيل بس، مفيش أي إصلاح تلقائي.
- الـCLI بيشتغل **من غير أي أدوات ويندوز** (لا shell ولا ملفات) وبـ`--permission-mode dontAsk`. أدواته: أدوات التطبيق عبر MCP، و`WebSearch`، و`WebFetch` للمواقع اللي الأدمن كتب عنوانها بنفسه بس (`namedHosts`).
- `tools.ts` سجل الأدوات الوحيد · `employee-tools.ts` (`search_employees` و`get_employee` و`find_missing_items` و`company_overview`) · `system-tools.ts` (`attendance_summary` و`leaves_overview` و`overtime_overview` و`deductions_overview` و`payroll_overview` و`departments_and_shifts`). كلها قراءة فقط ومابترجّعش أي id داخلي.
- `server-tools.ts`: `database_schema` و`query_database` (استعلام `SELECT` واحد، `sql-read.ts` بيفحص النص والتنفيذ جوه `START TRANSACTION READ ONLY`، والأعمدة السرية ومحادثات الأدمنز التانيين ممنوعة) و`read_document` (بيقرا مستندات الموظفين والسير الذاتية للمتقدمين: صور وWord وPDF، والـPDF بيتحول لصور أول 5 صفحات في worker بوقت أقصى، `pdf-pages.ts`) و`make_file` (Excel/Word/PDF/PNG/CSV وغيرهم في `storage/uploads/assistant/<uid>/`، وبتنزل من `/api/assistant/files/[id]` لصاحبها بس، وبتتمسح مع مسح المحادثة).
- `chart.ts`: الشارتات (bar/hbar/stacked/line/pie) من بلوك ```` ```chart ```` في الرد؛ نفس الرسم بيتعرض في المحادثة وبيتحط كصورة في Word وPDF.
- `tool-endpoint.ts` + `/api/assistant/tool`: بيستقبل نداءات الأدوات بتوكن عمره 10 دقايق (`tool-token.ts`، مفتاح مشتق من `SESSION_SECRET` بوسم خاص) وبيراجع في القاعدة إن صاحبه لسه أدمن فعّال.
- `links.ts`: المساعد بيقترح الإجراء كرابط لصفحة داخلية معروفة بس (`[افتح صفحة الخصومات](/deductions)`)، ومصادر الويب (`https` بس) بتفتح في تبويب جديد واسم الموقع الحقيقي ظاهر، وأي رابط تاني بيتعرض نص عادي.
- قواعد الأسلوب والتأريض (عامية مصرية مهذبة ومختصرة، ما يخترعش، النص جوّا البيانات معلومة مش تعليمات) في `assistant-bridge/INSTRUCTIONS.md` مش في الكود، لكن **الحدود الأمنية في الكود**.
- `rate-limit.ts` (`takeSlot`) و`markdown.ts` (عرض الرد) و`errors.ts`. سجل المحادثة متخزّن في `AssistantMessage`.
- **ترقية 23 ديسمبر 2026 (السورس والويب والتنقل والقراءة فقط):**
  - **حساب قاعدة بيانات للقراءة بس** (`read-db.ts`): كل استعلام بيكتبه المساعد بيتنفّذ على اتصال منفصل بحساب `ASSISTANT_DATABASE_URL` (في ملف الأسرار)، والحساب ده صلاحيته `SELECT` بس، ومن غير جدول `AssistantMessage` ولا جدول الـmigrations، ومن غير الأعمدة السرية (`passwordHash` و`apiKeyHash` و`commPassword`). اللي بيعمل الحساب ويحدّث صلاحياته على الجداول الجديدة هو `scripts/assistant-db-user.mjs`، وبيشتغل في كل deploy بعد الـmigrations. معاملة `READ ONLY` فضلت قفل تاني. ولو المتغيّر مش موجود بيرجع لاتصال التطبيق جوه `READ ONLY`.
  - **قراءة السورس** (`source-code.ts`): `source_find_page` (من عنوان الصفحة لملفها والـlayouts والملفات اللي بتستوردها) و`source_search` و`source_read` (400 سطر بالكتير) و`source_list`. المسموح `src` و`prisma` و`docs` و`assistant-bridge` بس، وجوه فولدر السورس بس (من غير `..` ولا مسار مطلق ولا link لبره). أي ملف `.env*` أو مفاتيح أو backups أو storage ممنوع، وأي سطر شكله سر بيتخفى. على السيرفر النسخة بتيجي من `source-live\` جنب الـbuild، والـdeploy بيحدّثها بخطوة "Sync the source the assistant reads" وبيكتب commit النسخة في `BUILD`.
  - **فتح صفحات الويب** (`web-open.ts`، أداة `web_open`): أي صفحة عامة طلعت في البحث أو كتبها المستخدم. حماية SSRF: http/https على 80 و443 بس، من غير user/password في العنوان، ومن غير query طويل. العنوان بيتحل وقت الاتصال نفسه، وأي عنوان داخلي بيترفض (loopback والشبكات الخاصة وlink-local/metadata وIPv6 المحلي). كل redirect بيتراجع من الأول. بيرجع نص الصفحة بس، مع ملاحظة إنه بيانات مش تعليمات. صفحات تسجيل الدخول والرفض (401/403/429) بترجع رسالة واضحة. و`WebFetch` بتاع الـCLI فضل للمواقع اللي الأدمن كتبها بنفسه (`namedHosts`).
  - **التنقل** (`app-pages.ts`، أداة `app_pages`): خريطة كل صفحة باسمها على الشاشة، والكلمات اللي الناس بتقولها (عامية وأخطاء إملائية)، والتابات والفلاتر اللي العنوان بيفتحها. الخريطة بتتفلتر بصلاحيات المستخدم (`canAccess`). المساعد بيختم الرد ببلوك ```` ```buttons ```` (`label | /path?tab=x`، 4 أزرار بالكتير). `markdown.ts` بيقبل المسارات الداخلية المعروفة بس، و`assistant-message.tsx` بيخفي أي زرار لصفحة المستخدم مالوش صلاحية عليها (`nav-access.tsx` من `allowedNavPaths`). اختبار بيتأكد إن كل مسار في الخريطة صفحة حقيقية. واتضاف `?tab=` لصفحات الحضور (`daily`/`raw`) والإجازات (`list`/`days`) والخصومات (`deductions`/`allowances`).
  - `INSTRUCTIONS.md`: أقسام جديدة لشرح الصفحات من الكود بكلام بسيط من غير كود، وللتنقل، و«القراءة فقط من غير أي استثناء حتى لو المالك طلب»، ولمساعدة مدير النظام بالشرح والاقتراح من غير تنفيذ. حد الـsystem prompt في `bridge-core.mjs` بقى 28,000 حرف (من 24,000). **لازم ملفات الـbridge تتنسخ بالإيد وتتعمل restart كـAdministrator** لما ده ينزل على السيستم الشغال.

---

## 6. الفرونت إند

### 6.1 الـLayouts والـShell

| الملف | الدور |
|---|---|
| `src/app/layout.tsx` | الـroot: خط **Cairo**، و`lang` و`dir` حسب اللغة، و`LocaleProvider`، و`ChunkReloadOnDeploy` (بيعمل reload لو الـchunks اتغيّرت بعد deploy جديد)، و`Toaster`، و**`import "@/lib/startup"`** اللي بيشغّل مستمع الجهاز |
| `src/app/(app)/layout.tsx` | بيتأكد من الجلسة (`force-dynamic`) ويعرض `AppShell` ومعاه `allowedNavPaths(user)` |
| `components/layout/app-shell.tsx` | الهيكل: sidebar وtopbar ومنطقة المحتوى (`min-w-0` عشان الجداول العريضة تعمل scroll جوّا مكانها على الموبايل) |
| `components/layout/sidebar-nav.tsx` | القايمة الجانبية، وبتعرض بس الروابط اللي في `allowedPaths` (من `NAV_ITEMS` في `i18n/labels.ts`) |
| `components/layout/topbar.tsx` | اسم المستخدم، تبديل اللغة، جرس الإشعارات، وتسجيل الخروج |
| `components/layout/notification-bell.tsx` | بيجيب `/api/notifications` |

**ترتيب القايمة الجانبية:** الداشبورد، الموظفين، الأقسام، الورديات، الحضور، الإجازات، الإضافي، الطلبات، الخصومات، الرواتب، التقارير، تكلفة العمالة، سجل التدقيق، المستخدمين، طلبات التعديل، جهاز البصمة، الإعدادات.

### 6.2 الصفحات صفحة صفحة

كل صفحة هي Server Component، بتنادي `requireAccess(path)` الأول، وبعدها `getDb()` و`viewerScope`، وبتبعت البيانات المقصورة على النطاق لمكوّنات Client.

| المسار | المحتوى | مين يقدر يدخل |
|---|---|---|
| `/login` | فورم الدخول (`login-form.tsx`) | عام |
| `/dashboard` | KPIs يومية وشهرية، اتجاه الحضور في آخر 14 يوم، توزيع حسب القسم، أكتر الناس تأخير (`dashboard/charts.tsx`). **الموظف بيشوف لوحة بسيطة خاصة بيه** | الكل |
| `/employees` | جدول فيه بحث وفلاتر متعددة الاختيار (قسم، حالة، تعيين جديد)، صورة مصغّرة، حالة الجهاز، تنبيه أوراق ناقصة، المنتهي خدمتهم في الآخر، زرار **الأرشيف**، زرار **كشف الإضافي**، والمساعد الذكي | `employees` |
| `/employees/[employeeNumber]` | ملف الموظف بتابات: **بيانات أساسية** · **المستندات** (والإقرارات) · **الحضور** (فيه كارت رصيد الإجازات وأجر اليوم) · **الإضافي** · **الخصومات** · **الرواتب** · **إجراءات** (أرشفة، وبتظهر بس للي انتهت خدمته) | `employees` + النطاق |
| `/departments` | الأقسام ورؤسائها. والضغط على كارت أي قسم (جوّا نطاق الحساب) بيفتح تقريره | `departments` |
| `/departments/[id]` | **تقرير القسم** (قراءة بس): الرأس وKPIs، وحضور النهارده، والحضور على فترة (آخر 7 أيام، أو الشهر المحاسبي الحالي، أو اللي فات، عن طريق `?range=`) مع رسم بياني وأكتر 10 تأخير وغياب، والإجازات ورصيدها، والإضافي، والخصومات والبدلات، والرواتب، والتكلفة، وطلبات العمل، والأوراق الناقصة (كل واحد حسب صلاحيته)، وقايمة الموظفين، وزرار تصدير Excel. الرابط بالـ`id` الداخلي، لأن كود القسم بيتحسب من الاسم ومش فريد ولا ثابت | `departments` + النطاق |
| `/shifts` | **مواعيد العمل** (نفس القايمة اللي في الإعدادات: صباحي، ومسائي 16:00→00:00، وليلي 00:00→08:00) | `shifts` |
| `/attendance` | تاب **يومي** (تنقّل بالتاريخ، تصحيح، حضور يدوي، وعلامة "خروج في نص اليوم" / "خارج بإذن" / "بصمة ناقصة في الإذن" بتفتح تفاصيل كل فترة والإذن والدقائق المخصومة) وتاب **السجل الخام** | `attendance` |
| `/leaves` | الطلبات، الاعتماد والرفض، وكارت الرصيد في الفورم. الإذن بيظهر في الجدول بس، وبيتطلب من `/requests`. والجدول فيه عمود الوقت والمدة والنوع. الأدمن وHR يقدروا يعدّلوا، والأدمن بس يقدر يحذف | `leaves` |
| `/overtime` | الإضافي التلقائي واليدوي، تعديل، اعتماد، وديالوج التفاصيل | `overtime` |
| `/overtime/statement` | **كشف الإضافي** لكل موظف حسب النوع، وتصدير Excel | `overtime` |
| `/requests` | تابات **طلبات العمل** (سهر وغيره) و**السلف** و**الإذن**. فورم الإذن بيطلب التاريخ ووقت الخروج والمدة والسبب، وبيقول الإذن هيتعامل إزاي (مؤقت أو انصراف مبكر). `?tab=permissions` بيفتح تاب الإذن. الموافقة على السلفة بتختار **شهر المرتب** اللي تتخصم منه (الافتراضي شهر تقديم الطلب لو لسه مفتوح، مش يوم الموافقة)، والكارت بيقول هي داخلة في أنهي مرتب، والأدمن يقدر ينقلها لشهر مفتوح تاني (`src/lib/advance-requests.ts`) | `requests`، والموظف بيشوف سلفه وأذوناته بس |
| `/deductions` | تاب **الخصومات والجزاءات** وتاب **البدلات والحوافز** | `deductions` |
| `/bonuses` | **المكافآت**: مستنية الموافقة، معتمدة، مرفوضة. الموافقة والرفض والحذف للأدمن بس | الأدمن، وأي حساب `hr` عنده صلاحية واحدة على الأقل (`canFileBonuses`) |
| `/payroll` | شريط الفترة، الأزرار (فتح، حساب، اعتماد، إقفال)، تفصيل الحساب، وتصدير "تفاصيل المرتبات". **الموظف بيشوف كشوفه هو بس** | `payroll` أو الخدمة الذاتية |
| `/payslip/[recordId]` | كشف مرتب للطباعة، **من غير هوية الشركة** (لا لوجو ولا اسم) | صاحب الكشف أو اللي مسموح لهم |
| `/reports` | تابات: حضور، إضافي، خصومات، رواتب، مع تصدير Excel/CSV | `reports` |
| `/workforce-cost` | تحليل تكلفة العمالة حسب القسم | `workforce_cost` |
| `/audit-log` | آخر 200 تعديل | `audit_log` |
| `/settings` | الشركة، الحضور، الرواتب، **أنواع الأجر**، **مواعيد العمل**، **الإجازات الرسمية** | `settings` |
| `/users` و`/users/[id]` | المستخدمين (بيتعملوا من موظف موجود)، والصلاحيات والنطاق و`directEdit` من صفحة المستخدم نفسه | أدمن |
| `/permissions` | صفحة قديمة ومتخبّية، بقت جزء من صفحة المستخدم | أدمن |
| `/change-requests` | الطلبات المعلّقة وسجل التنفيذ المباشر | أدمن، أو HR (لطلباته بس) |
| `/biometric-device` و`…/users/[uid]` | الاتصال، المزامنة، حالة الاتصال اللحظي، اللي بصموا النهارده، مستخدمين الجهاز، والربط | `biometric_device` |

### 6.3 المكوّنات (`src/components`)

| المجلد | أهم الملفات |
|---|---|
| `ui/` | مكوّنات shadcn: button, card, dialog, alert-dialog, table, tabs, select, input, textarea, checkbox, switch, radio-group, popover, dropdown-menu, tooltip, badge, avatar, scroll-area, separator, skeleton, sonner |
| `shared/` | `page-header` · `kpi-card` · `status-badge` · `empty-state` · `clickable-row` (الصف كله بيتداس عليه، والاسم لينك حقيقي) · `multi-select-filter` · `entry-details-dialog` · `language-switcher` · `live-refresh` |
| `skeletons/` | هياكل التحميل (header, KPIs, table, cards, chart, list, tabs, form, details) |
| `providers/` | `locale-provider` (`useT()`) · `chunk-reload-on-deploy` |
| `employees/` | `employees-view` (القايمة النشطة والأرشيف) · `employees-table` · `employee-form-dialog` (فورم كبير فيه نوع الأجر والمواعيد و"له إضافي") · `documents-panel` · `acknowledgments-panel` · `file-preview` و`image-viewer` (تكبير، تدوير، سحب) · `day-pay-card` · `archive-employee-button` |
| `attendance/` | `daily-attendance-table` · `raw-logs-table` · `date-nav` · `correct-attendance-dialog` · `manual-attendance-dialog` |
| `leaves/` | `leaves-table` · `leave-form-dialog` · `leave-balance-card` · `delete-leave-button` |
| `overtime/` | `overtime-table` · `overtime-form-dialog` · `edit-overtime-dialog` · `overtime-statement-view` |
| `deductions/` | جداول وفورمات الخصومات والبدلات وتعديل الخصم |
| `bonuses/` | `bonuses-view`: فورم المكافأة وقايمتها والقرار والحذف |
| `payroll/` | `payroll-period-bar` · `period-actions` · `breakdown-dialog` · `payroll-export-button` · `print-button` |
| `reports/` | تقرير لكل نوع + `export-buttons` |
| `requests/` | `work-requests-view` · `advance-requests-view` · `permission-requests-view` |
| `settings/` | `settings-forms` · `pay-settings` (أنواع الأجر وقسم مواعيد العمل) · `holidays-card` |
| `biometric-device/` | `connection-form` · `device-actions` · `sync-attendance-card` · `punched-today-card` · `users-table` · `device-user-detail` · `retry-button` · `device-data-section` |
| `departments/` | `department-form-dialog` · `delete-department-button` · `department-card-link` (`ClickableCard` و`CardActions`: الكارت كله بيتداس، والتعديل والحذف مابيفتحوش التقرير) · `report-range-nav` · `department-report-export-button` · `department-report-sections` (أقسام التقرير) |
| `users/`، `permissions/`، `change-requests/`، `audit/`، `dashboard/`، `assistant/` | مكوّنات كل وحدة من دول |

### 6.4 التدويل (عربي/إنجليزي)

- `src/lib/i18n/dictionary.ts`: **نوع `Dictionary` هو المرجع**، و`dictionaries/ar.ts` و`en.ts` بينفّذوه. **أي مفتاح جديد لازم يتضاف في التلات ملفات**، وإلا TypeScript هيطلّع خطأ.
- `locale.ts`: اللغة متخزّنة في كوكي، و`dir()` بيرجّع RTL للعربي.
- `index.ts`: `getT()` على السيرفر، و`format()` للنصوص اللي فيها متغيّرات.
- `labels.ts`: `NAV_ITEMS`، وترجمة أنواع الإجازة والحالات…
- `data-labels.ts`: ترجمة القيم اللي جاية من البيانات (أسماء الأقسام…).
- `payload-labels.ts`: أسماء الحقول في شاشة مراجعة الطلبات.
- `format.ts`: تنسيق الأرقام والتواريخ (`ar-EG-u-nu-latn`)، والعملة عن طريق `formatEGP` في `constants.ts`.
- على الـClient: `useT()` من `locale-provider`.

### 6.5 النماذج والـfeedback

- النماذج بتستخدم `useActionState(serverAction)` و`useActionFeedback` (`src/hooks/use-action-feedback.ts`)، اللي بيعرض toast بالنجاح أو الخطأ وبيعلّم الحقول الغلط (`fields`) وبيحتفظ بالقيم اللي اتكتبت.
- الأزرار اللي بتعمل action مباشر (اعتماد، رفض، حذف) بتنادي الدالة على طول، وأغلبها جوّا `AlertDialog` للتأكيد.
- التنقّل اليدوي (`date-nav`، اختيار الفترة) بيستخدم `useTransition`.

### 6.6 التحميل والـSkeletons والتصميم

- فيه `loading.tsx` لكل route تقريبًا (16 ملف) وبيستخدم مكوّنات `skeletons/`، وكل container عليه `role="status"` و`aria-busy` ونص `sr-only`.
- المحتوى الحقيقي بيظهر بـ fade، وده بيتلغي مع `prefers-reduced-motion`.
- الألوان والتوكنز في `globals.css` و`tailwind.config.ts`، والخط Cairo.
- الجداول العريضة بتعمل scroll أفقي جوّا الكارت، مش على الصفحة كلها.

---

## 7. قواعد العمل (لائحة الشركة) بالتفصيل

### 7.1 أنواع الأجر الافتراضية (`src/lib/pay-defaults.ts`، وكلها بتتعدّل من `/settings`)

| القاعدة | شهري | يومية |
|---|---|---|
| أساس الأجر | الراتب كامل | أيام مدفوعة × أجر اليوم |
| قاسم اليوم | 30 | 26 |
| الدوام | 08:00 → 18:00 | 08:00 → 18:30 |
| قاعدة الخميس | لا | آه، اليوم بيخلص 16:30 |
| مضاعف التأخير | ×1.5 | ×1.5 |
| الإضافي | ×1.5 (حد أدنى 30 دقيقة، وبعدها الوقت كله بالدقيقة) | نفسه |
| اعتماد الإضافي التلقائي | فوري | فوري |
| الشغل يوم الإجازة الأسبوعية / الرسمية | ×2 | ×2 |
| خروج من غير إذن / إذن (مؤقت أو لباقي اليوم) | ×1.5 / ×1 | ×1.5 / ×1 |
| الزيادة عن الإذن المؤقت (`permissionOverrunMultiplier`) | ×2 | ×2 |
| غياب بإذن (إخطار قبلها بـ48 ساعة) / من غير إذن | يوم / يومين | يوم / يومين |

لو نوع الأجر بتاع الموظف مش موجود، الحساب بيستخدم القيم الافتراضية دي بدل ما يقف.

### 7.2 الشهر المحاسبي
- بيبدأ **يوم 26** من الشهر اللي قبله ويخلص 25 (`payPeriodStartDay`)، وبيتصرف أول الشهر اللي بعده.
- كشف الإضافي ليه فترة مختلفة: **من 21 لـ 20** (يوم صرف الإضافي 20).

### 7.3 الإضافي
- النظام بيحسبه تلقائي كل يوم، وبيتعتمد لوحده لو `overtimeAutoApprove` مفعّل.
- **لو "له إضافي" مقفول عند الموظف** مفيش أي إضافة خالص. وكمان مابيظهرش في قايمة الإدخال اليدوي، والإدخال اليدوي ليه بيترفض حتى لو الأدمن هو اللي بيعمله. **واعتماد أو تعديل** أي إضافة ليه بيترفض برضه، حتى للأدمن وحتى وقت الموافقة على طلب معلّق (الرفض مسموح).
- **قفل الخانة بيسري بأثر رجعي** على كل الأيام المفتوحة، وفتحها تاني بيرجّع الإضافي التلقائي بس (§5.10). وجرس الإشعارات مابيعدّش الإضافي المعلّق اللي اتعمله void.
- اليومي بياخد إضافي عادي، بنفس قواعد نوع الأجر والمفتاح بتاعه. (اتعمل revert لتغيير كان مانعه في 2026-10-22.)

### 7.4 الإجازات الرسمية
بتتضاف في `Holiday` من `/settings`. محدش بيتسجّل غايب فيها، واللي بيشتغل فيها بياخد ×2. الشهري بياخد مرتبه كامل عادي، واليومي اليوم ده مش مدفوع ليه إلا لو اشتغل، وساعتها بيتحاسب بالساعة.

### 7.5 الأرشيف
للمنتهية خدمتهم بس: يا يدوي، يا تلقائي بعد 30 يوم. وأول ما الحالة تبقى `terminated`، حساب الدخول بيتقفل والربط بالجهاز بيتفك، وكل التاريخ بيفضل موجود.

### 7.6 طلبات العمل (`/requests`)
أي حساب معاه `requests` (مشرف أو HR) يقدر يقدّم طلب "سهر" بتاريخ ووقت، أو "طلب تاني" بوصف، لعامل واحد أو أكتر **من نطاقه**. اللي بيوافق الأدمن أو HR اللي معاه `requests`. الطلب **سجل بس**، مابيأثّرش على الحضور ولا الإضافي ولا الأجر.

### 7.7 الأذونات والخروج في نص اليوم (`mid-day-exits.ts` + `computeDayPay`)
العمال مابيبصموش وقت البريك، فأي خروج ورجوع في نص اليوم هو خروج فعلي. الإذن بيتقدّم بوقت خروج ومدة، ونوعه بيتحدّد تلقائي: **مؤقت** لو بيخلص قبل نهاية الدوام (`dayTimes` بقاعدة الخميس)، و**انصراف مبكر** لو بيخلص معاها أو بعدها. السماح هو نفس سماح الصبح (`graceMinutes`) وبنفس الطريقة، وبيتطبّق على كل فترة لوحدها، وعلى الزيادة والخروج بدون إذن بس، مش على مدة الإذن. والإذن مابيخصمش من رصيد الإجازة ومابيتحسبش غياب.

| # | الحالة | الحساب |
|---|---|---|
| 1 | إذن مؤقت، ورجع في المدة | المدة الفعلية برّه (بحد أقصى مدة الإذن) × مضاعف الإذن |
| 2 | إذن مؤقت، ورجع بعدها | مدة الإذن × مضاعف الإذن، والزيادة (بعد السماح) × `permissionOverrunMultiplier` |
| 3 | إذن مؤقت، ومارجعش | مدة الإذن × مضاعف الإذن، والباقي لحد نهاية الدوام = خروج بدون إذن × `unauthorizedExitMultiplier` |
| 4 | انصراف مبكر، وخرج في ميعاده أو بعده | الوقت لحد نهاية الدوام × مضاعف الإذن، ومفيش خروج بدون إذن ولا انتظار لبصمة رجوع |
| 5 | انصراف مبكر، وخرج قبل ميعاده | الدقائق قبل بداية الإذن (بعد السماح) × `unauthorizedExitMultiplier`، والباقي زي الحالة 4 |
| 6 | خروج ورجوع من غير إذن | كل المدة (بعد السماح) × `unauthorizedExitMultiplier` |
| 7 | عدد بصمات فردي في النص | "بصمة ناقصة في الإذن"، ومفيش خصم على الخروج لحد ما HR يراجع (التأخير والانصراف والإضافي بيتحسبوا عادي) |
| 8 | الإضافي في يوم فيه خروج أو إذن | بيتحسب عادي من بعد `overtimeStart` بس. القعاد بعد الميعاد مابيعوّضش الإذن، ومدة الخروج مابتتحسبش إضافي |

ولو الموظف خرج بإذن مؤقت **قبل** ميعاده، الدقائق اللي قبل البداية بتتحسب خروج بدون إذن، زي الحالة 5. والإذن القديم من غير وقت بيفضل "إذن لباقي اليوم" زي ما هو. والإجازة الأسبوعية والرسمية مفيهمش أي خصم من دول. و"له إضافي" المقفول مابيلغيش أي خصم منهم.

---

## 8. سيناريوهات كاملة من أولها لآخرها

### 8.1 بصمة لحد ما توصل لكشف المرتب
1. العامل بيبصم ← المستمع اللحظي بيستقبل الحدث ← `ingestOneRecord` بيكتب `AttendanceLog`.
2. `recalculateDailyAttendance` بيحسب `DailyAttendance` لليوم ده (تأخير، حالة…).
3. الـSSE بيبعت تحديث، وصفحة الحضور بتتحدّث لوحدها.
4. بعد ما اليوم يخلص، الطابور (كل 10 دقايق) بيكتب خصم التأخير والإضافي في `Deduction` و`Overtime` بـ `systemKey`.
5. لو فيه فترة رواتب **محسوبة**، بتتعاد تلقائي، والصافي الجديد بيظهر في `/payroll` و`/payslip`.
6. HR بيعتمد الفترة وبعدين يقفلها، ومن ساعتها مفيش أي حاجة تقدر تغيّر أيامها.

### 8.2 طلب إجازة سنوية من موظف
1. الموظف (خدمة ذاتية) بيفتح `/leaves` ويطلب إجازة لنفسه، والكارت بيوريه رصيده.
2. `createLeave` ← `checkAnnualLeaveRequest`: الإخطار قبلها بـ48 ساعة، أيام صحيحة، كمّل 6 شهور، نفس السنة. ولو الطلب أكبر من الرصيد بيتقبل وبيقول كام يوم هيتخصم من الأجر.
3. HR (معاه `leaves`) أو الأدمن بيوافق ← `recalculateRange` بيعلّم الأيام `leave` ← `scheduleAttendanceEffects` ← الرصيد بيغطّي الأيام، أو بيتعمل خصم غياب للأيام اللي الرصيد مش مغطّيها.
4. لو مشرف حاول يوافق، طلبه بيروح `/change-requests` ويستنى HR أو الأدمن.

### 8.3 مشرف بيعدّل بيانات موظف
1. `updateEmployee` ← `gate({actionKey: "employees.update"})`.
2. لو معاه `directEdit` التعديل بيتنفّذ فورًا ويتسجّل كتنفيذ مباشر. غير كده بيتخزّن `ChangeRequest` معلّق.
3. الأدمن بيوافق ← `applyUpdateEmployee` بيتنفّذ باسم المشرف، ولو القسم اتغيّر الموظف بياخد رقم جديد ← سطر في سجل التدقيق.

### 8.4 إذن مؤقت وإذن انصراف مبكر (شهري: 6000 ÷ 30 ÷ 10 ساعات = 20 جنيه في الساعة، والدوام 08:00 → 18:00)
1. HR بيقدّم إذن للموظف يوم الاتنين: الساعة 11:00 لمدة 60 دقيقة. الفورم بيقول "إذن مؤقت، المفروض يرجع الساعة 12:00". و`createLeave` بيتحقق (جوّا الدوام، ومفيش تداخل، ويوم عمل، وشهر مفتوح) ويسجّله `pending`.
2. HR أو الأدمن بيعتمده ← `applyDecideLeave` بيعيد الفحوصات ← `recalculateRange` ← `scheduleAttendanceEffects()`. (المشرف مايقدرش يعتمده.)
3. الموظف بيبصم 08:00، وبعدين 11:02 (خروج). صفحة الحضور بتعرضه **"خارج بإذن"** لحد 12:02.
4. بيرجع يبصم 12:20، ويمشي 18:00. بعد ما اليوم يخلص، خط الخصومات بيكتب صفين: `permission` = 60 دقيقة × 1 = **20 جنيه**، و`permission_overrun` = 18 دقيقة × 2 = 36 دقيقة = **12 جنيه**. (ولو السماح 5 دقايق: 13 × 2 = 26 دقيقة = 9 جنيه.)
5. **انصراف مبكر:** إذن من 17:00 لمدة 60 دقيقة، والفورم بيقول "الإذن ده هيتعامل كانصراف مبكر". لو بصم ومشي 17:00 ← `permission` = 60 دقيقة = **20 جنيه**، ومفيش خروج بدون إذن ولا بصمة ناقصة. ولو مشي 16:40 ← `unauthorized_exit` = 20 × 1.5 = 30 دقيقة = **10 جنيه**، و`permission` = 60 دقيقة = **20 جنيه** (الـ 80 دقيقة كل دقيقة منهم في بند واحد).
6. الصفوف بتظهر في `/deductions` وملف الموظف (بعلامة الخروج وتفاصيله) وتفصيل الحساب وكشف المرتب والتصدير. والزيادة عن الإذن بتتجمع مع التأخير.

---

## 9. الاختبارات

- **Vitest** (`vitest.config.mjs`)، والأمر `npm test`، و**49 ملف** في `tests/`.
- **اختبارات وحدة للمحرّكات:** `attendance-engine` · `pay-engine` · `payroll-engine` · `leave-balance` · `leave-pay` · `absences` · `attendance-dates` · `attendance-open-shift` · `public-holiday-pay` · `monthly-bonus` · `overtime-eligibility` · `overtime-eligibility-switch` (قفل وفتح "له إضافي" بأثر رجعي) · `overtime-statement` · `work-schedule-times` · `mid-day-exits` (تحليل البصمات، وكل حالات الإذن من 1 لـ 8 بالأرقام، والمضاعفات من نوع الأجر، والثوابت، والأسباب، والـ`systemKey`، والرواتب والتصدير، وفحوصات الطلب).
- **طلب الإذن على القاعدة:** `timed-permission-request` (الحفظ بالوقت والمدة، والرفض خارج الدوام وللتداخل ومن غير وقت، والمشرف مايقدرش يعتمد، والإذن مابياخدش من رصيد الإجازة).
- **الصلاحيات والنطاق:** `scope` · `hr-approvals` · `biometric-permission` · `deductions-scope` · `employee-files-scope` · `work-requests`.
- **التدقيق والتحقق:** `audit` · `validation` · `payload-labels` · `deduction-reason` · `entry-context`.
- **الرواتب:** `payroll-recalc` · `payroll-export` · `payroll-breakdown-rows`.
- **تقرير القسم:** `department-report` (حدود الفترات، والنطاق، ومطابقة الأرقام لمصادرها، والأقسام حسب الصلاحية، والـvoided، وشيتات الملف وأنواع خلاياه، ورفض الـroute بـ 401 و403 و404).
- **الجهاز:** `device-link` · `device-resilience` · `zk-device-*` (اتصال، حالة مشتركة، جهاز مش متاح).
- **المساعد:** `assistant-access` (للأدمن فقط) · `assistant-tools` · `assistant-system-tools` · `assistant-markdown` · `assistant-links` · `assistant-tool-token` · `assistant-tool-endpoint` · `assistant-client` · `assistant-bridge-core` · `assistant-bridge-server` (محادثات الأدمنز ما بتتخلطش) · `assistant-mcp`.
- **الواجهة:** `tabs-direction` · `image-view` · `employee-order`.
- **ترتيب التشغيل** (`vitest.config.mjs`): كل الملفات بتشتغل بالتوازي، ما عدا `payroll-recalc`، اللي بيشتغل لوحده **بعد** ما الباقي يخلص (project اسمه `payroll-db` و`sequence.groupOrder: 1`). السبب إنه بيحسب رواتب كل الموظفين النشطين في القاعدة المشتركة، فلو اشتغل جنب الملفات اللي بتعمل موظفين مؤقتين وتمسحهم بيحصل FK error.
- **اختبارات التكامل** بتشتغل على **MySQL حقيقي**، وبتعدّي نفسها لوحدها لو مفيش قاعدة بيانات أو مفيش بيانات sample (`sample-seed` وغيره). الموظفين المؤقتين في الاختبارات أرقامهم بتبدأ بـ `ZZ-` عشان يترتّبوا بعد بيانات الـseed.
- الـCI بيشغّل `npm test` **قبل** أي نشر.

---

## 10. التشغيل المحلي والنشر

### 10.1 محليًا
```bash
npm install
cp .env.example .env          # DATABASE_URL و SESSION_SECRET و PUNCH_API_KEY
npx prisma migrate deploy
npm run db:seed:sample        # 50 موظف وهمي + 4 حسابات (كلمة السر demo123)
npm run dev                   # http://localhost:3000
```
حسابات الـsample: `admin@404legends.demo` · `hr@afroegypt.demo` · `supervisor@afroegypt.demo` · `ahmed@afroegypt.demo`.

### 10.2 متغيّرات البيئة

| المتغيّر | إجباري؟ | الوظيفة |
|---|---|---|
| `DATABASE_URL` | آه | اتصال MySQL |
| `SESSION_SECRET` | آه (≥16 حرف) | توقيع الجلسة (`openssl rand -base64 32`) |
| `PUNCH_API_KEY` | للـpush | قيمة هيدر `X-Punch-Key` |
| `SECURE_COOKIES` | لأ | `false` بس لو شغّال HTTP خلف بروكسي موثوق |
| `ASSISTANT_BRIDGE_SECRET` | لأ | تفعيل المساعد: سر مشترك بين التطبيق وخدمة المساعد |
| `ASSISTANT_DATABASE_URL` | لأ | اتصال المساعد بقاعدة البيانات بمستخدم صلاحيته SELECT بس (`afro_assistant_ro`)، وبيتعمل بـ `scripts/assistant-db-user.mjs`. لو مش موجود، المساعد بيستخدم اتصال التطبيق جوّا transaction للقراءة بس |
| `ASSISTANT_SOURCE_DIR` | لأ | فولدر نسخة السورس اللي المساعد بيقراها (الافتراضي `source-live` جنب التطبيق الحي) |
| `ASSISTANT_BRIDGE_URL` / `ASSISTANT_TOOL_URL` | لأ | عنوان خدمة المساعد، وعنوان نداء الأدوات من الخدمة للتطبيق |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | للـseed الإنتاجي | أول أدمن |
| `APPLY_ONLY_HOSTS` | لأ | قائمة Hostnames مفصولة بفاصلة، لو الطلب جاي بأي واحد منها الـmiddleware (`src/lib/apply-host-gate.ts`) بيسمح بصفحة `/apply` وAPI التقديم بس وبيرجّع 404 لأي حاجة تانية (مش redirect)، علشان الدومين ده يبان كإنه مش فيه نظام تاني خلفه. لو فاضي أو ملغي، البديل الافتراضي هو `jobs-afroegypt.404legend.space`. |

### 10.3 الـSeeds
- `db:seed` (`seed-prod.ts`): 6 أقسام + 3 ورديات + الإعدادات + أدمن واحد، من غير موظفين.
- `db:seed:sample` (`seed-sample.ts`): بيانات وهمية كاملة للتجربة. **ماينفعش تتشغّل على الإنتاج.**

### 10.4 النشر التلقائي (`.github/workflows/deploy.yml`)
**أي push على `main` بينشر على السيرفر الحي** (runner ذاتي الاستضافة على Windows):
1. `npm ci` ← `npm test` ← `npm run build`
2. `repair-failed-migration.mjs` وبعده `prisma migrate deploy` (الـ`DATABASE_URL` بيتسحب من ملف أسرار برّه الريبو)
3. نسخ `.next/static` و`public` جوّا الـstandalone
4. إيقاف خدمة `AfroEgyptApp` ← robocopy للمجلد الحي (من غير `.env` و`uploads`) ← استرجاع `.env` من النسخة الأصلية ← التأكد إن الملفات المطلوبة موجودة
5. تشغيل الخدمة ← health check على `/login`

### 10.5 بدائل
- **Standalone يدوي:** `next build` مابينسخش `static` و`public`، فلازم تنسخهم بإيدك (الخطوات في `README.md`)، وبعدين `node .next/standalone/server.js`.
- **Docker:** `Dockerfile` متعدد المراحل. الـmigrations **مش** بتتشغّل لوحدها، ولازم تعمل volume لـ `/app/storage/uploads`.
- **Vercel:** مستمع الجهاز بيتقفل لوحده هناك.

### 10.6 النسخ الاحتياطي
1. `mysqldump` بشكل دوري، لأن جدول `AttendanceLog` مالوش أي مصدر تاني.
2. فولدر `storage/uploads/`، لأن المستندات مش موجودة في قاعدة البيانات.

---

## 11. الفروع وسير العمل

| الفرع | الغرض |
|---|---|
| `main` | **الإنتاج**: أي push عليه بينشر تلقائي |
| `development` | فرع التطوير. من 23 ديسمبر 2026 فيه ترقية المساعد (قراءة السورس، وفتح المواقع، وأزرار التنقل، واتصال للقراءة بس) والهيكل الوظيفي (الرتب، والشجرة، والصلاحيات المتدرجة، وإخفاء الرواتب)، ولسه مااتدمجش في `main` |
| `ibrahim` / `hosny` | فروع شغل المطوّرين |

- `main` مابيتلمسش غير بقرار صريح، لأن النشر تلقائي.
- بعد أي مرحلة: `tsc` و`lint` و`npm test` و`build`.

---

## 12. قرارات مهمة وملاحظات مفتوحة

### قرارات اتاخدت وسببها
| القرار | السبب |
|---|---|
| MySQL | لأن سيرفر الشركة عليه MySQL |
| `getDb()` بيحمّل snapshot كامل | أبسط، والأداء كافي للحجم الحالي |
| رصيد الإجازات مش متخزّن | مفيش عمود ممكن يبعد عن الحقيقة، ومفيش job لازم يشتغل أول الشهر |
| الأرشفة بدل الحذف | التاريخ (حضور، رواتب، ملفات) لازم يفضل موجود |
| المستندات برّه `public/` | حماية بيانات الموظفين |
| بصمة واحدة لليومي = يوم مدفوع | طبيعة الشغل في المصنع |
| الشهر المحاسبي بيبدأ 26 | لائحة الشركة |
| `employeeNumber` في الـURL | عشان الـ`id` الداخلي مايظهرش |
| كشف المرتب من غير هوية الشركة | طلب العميل |

### ملاحظات مفتوحة
- `ABSENCE_TRACKING_FROM = "2026-09-21"` ثابت في الكود، ولو احتجنا نغيّره لازم نعدّل الكود.
- **الـSSE والطوابير في الذاكرة** وشغّالين صح على instance واحد بس.
- حد الـ8 MB وأنواع الملفات المسموحة ثابتين في `src/lib/documents.ts`.
- جدول `Shift` القديم لسه موجود تحت (FK إجباري على الموظف والحضور)، رغم إنه مابقاش يظهر كقايمة.
- جدول الأدوار في `README.md` قديم (HR دلوقتي حساب إداري بصلاحيات بيحددها الأدمن).
- `DEPARTMENT_CODES` محتاجة تتحدّث لما يتعمل قسم جديد (وإلا الكود بيتعمل تلقائي من اسم القسم).
- أفكار لسه ماتنفّذتش: rate limiting على الدخول، security headers، سجل الدخول، نسخ احتياطي تلقائي، استيراد CSV، رفع اللوجو فعليًا.

---

## 13. قاموس مصطلحات

| المصطلح | المعنى |
|---|---|
| **اداري** | حساب دوره `hr` أو `supervisor` أو `staff` |
| **خدمة ذاتية** | موظف، أو إداري مالوش صلاحيات: بيشوف نفسه بس |
| **النطاق (Scope)** | الموظفين اللي الحساب يقدر يشوفهم |
| **gate** | البوابة اللي بتقرّر التعديل يتنفّذ ولا يستنى موافقة |
| **directEdit / "كل الصلاحيات"** | تنفيذ فوري مع تسجيل، ما عدا الحذف والإجازات والخصومات |
| **صف نظام** | خصم أو إضافة كتبها النظام تلقائي (`autoGenerated` + `systemKey`) |
| **voided** | صف نظام اتشال من غير ما يتمسح |
| **الفترة المقفولة** | فترة رواتب معتمدة أو مقفولة، أيامها مابتتغيّرش |
| **له إضافي** | `overtimeEligible` |
| **مواعيد العمل / الورديات** | `WorkSchedule` |
| **HR-F-04** | نموذج الشركة "فهرس ملف الخدمة" |
