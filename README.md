# 🍲 ភោជនីយដ្ឋាន ភូមិយើង (Phum Yeung Restaurant)
### All-in-One Food & Restaurant E-Commerce Platform (Flutter + Node.js + Firebase Firestore + React Admin)

[![Flutter](https://img.shields.io/badge/Flutter-3.x-02569B?logo=flutter&logoColor=white)](https://flutter.dev)
[![Dart](https://img.shields.io/badge/Dart-3.x-0175C2?logo=dart&logoColor=white)](https://dart.dev)
[![State Management](https://img.shields.io/badge/Riverpod-3.5-blue)](https://riverpod.dev)
[![Backend](https://img.shields.io/badge/Node.js-Express-339933?logo=nodedotjs&logoColor=white)](./backend)
[![Database](https://img.shields.io/badge/Firebase-Cloud%20Firestore-FFCA28?logo=firebase&logoColor=black)](https://firebase.google.com/docs/firestore)
[![Admin Panel](https://img.shields.io/badge/React-Vite%20Admin-61DAFB?logo=react&logoColor=black)](./admin_panel)
[![Payment](https://img.shields.io/badge/NBC%20Bakong-KHQR-red)](https://bakong.nbc.org.kh)

---

## 🌟 សេចក្តីសង្ខេបគម្រោង (Project Overview)

គម្រោង **ភោជនីយដ្ឋាន ភូមិយើង (Phum Yeung Restaurant)** គឺជាប្រព័ន្ធ E-Commerce ផ្នែកម្ហូបអាហារពេញលេញ (Full-Stack) ដែលរួមមាន៖
1. **`flutter_app/`** — កម្មវិធីអតិថិជន (Customer App) សម្រាប់ **Web Browser, Android, iOS និង Desktop**។
2. **`backend/`** — Node.js (Express) REST API ភ្ជាប់ជាមួយ **Firebase Cloud Firestore (Spark Free Plan)**, Email OTP, និងប្រព័ន្ធទូទាត់ **NBC Bakong KHQR**។
3. **`admin_panel/`** — ផ្ទាំងគ្រប់គ្រងសម្រាប់អ្នកគ្រប់គ្រងហាង (React + TypeScript + Vite)។

### 🌐 ដំណភ្ជាប់សំខាន់ៗ (Links & Endpoints)
* 🐙 **GitHub Repository:** [https://github.com/Vatana007/App-ECommerce-Flutter.git](https://github.com/Vatana007/App-ECommerce-Flutter.git)
* 🏠 **Local Backend API (Dev Default):** `http://localhost:5000/api` (ឬ `http://10.0.2.2:5000/api` សម្រាប់ Android Emulator)
* ☁️ **Cloud Backend API:** `https://e-restaurant-uk4w.onrender.com/api`
* 📡 **Health Check:** `/api/health` → `{"ok":true,"db":"firestore"}`

---

## ✨ មុខងារសំខាន់ៗ (Key Features)

### 🍱 ១. បញ្ជីមុខម្ហូប និងប្រភេទម្ហូប (Food Catalog & Categories)
- ទាញយកបញ្ជីប្រភេទម្ហូប និងមុខម្ហូបពី **Firebase Cloud Firestore** តាមរយៈ API (មាន In-Memory Cache ៥ នាទី ដើម្បីកាត់បន្ថយ Firestore reads)។
- គាំទ្រប្រភេទម្ហូបដូចជា៖ `មុខម្ហូបពិសេស`, `ទា និង ក្ងាន`, `មាន់ស្រែ`, `សាច់ជ្រូក`, `សាច់គោ`, `អន្ទង់ និង កង្កែប`, `ត្រី និង ក្តាម`, `គ្រឿងសមុទ្រ`, `សម្ល និង ស៊ុប`, `ភេសជ្ជៈ`។
- មុខងារស្វែងរក (Search), តម្រៀបតាមប្រភេទ, មុខម្ហូបពេញនិយម (Featured) និងបញ្ជីពេញចិត្ត (Wishlist)។

### 🔐 ២. ប្រព័ន្ធគណនីអតិថិជន និងរូបភាព Profile (Customer Auth, OTP & Avatar)
- **ចុះឈ្មោះ និងផ្ទៀងផ្ទាត់ OTP (Register & 6-Digit Email OTP):** ផ្ញើលេខកូដ ៦ ខ្ទង់តាម Email (ឬ `devCode` ក្នុង Dev Mode ពេលមិនទាន់កំណត់ SMTP)។
- **ចូលប្រើ (Login):** ចូលប្រើដោយ Email និង Password ជាមួយ JWT Token Authentication (`Bearer <token>`)។
- **កែប្រែព័ត៌មាន និងរូបភាព Profile (Profile & Avatar Storage):**
  - អតិថិជនអាចបន្ថែម/ប្តូរ/លុបរូបភាព Profile (គាំទ្រ `JPG`, `PNG`, `WebP` ទំហំតូចជាង `250KB`, ពិនិត្យ magic bytes ទាំងនៅ App និង Backend)។
  - **កន្លែងរក្សាទុករូបភាព៖** រូបភាពត្រូវបានបម្លែងជា Base64 Data URI (`data:image/...;base64,...`) ហើយរក្សាទុកក្នុង **Cloud Firestore** (Collection `customers` → Document `<userId>` → Field `avatar`) មិនចាំបាច់ប្រើ Firebase Storage ទេ និងរក្សាទុក Cache លើឧបករណ៍/Browser (`customer_user_data` ក្នុង `FlutterSecureStorage` / `localStorage`)។

### 💳 ៣. ប្រព័ន្ធទូទាត់ប្រាក់ Bakong KHQR (NBC Standard KHQR)
- បង្កើត KHQR String និង QR Code តាមស្តង់ដារ **NBC Bakong** ជាមួយ **MD5 Hash** សម្រាប់តាមដានការទូទាត់។
- គាំទ្រការពិនិត្យស្ថានភាពទូទាត់ទាំង **Auto-Polling** និង **ពិនិត្យដោយដៃ** តាម `POST /api/payments/bakong/check-md5`។

### 💵 ៤. ប្រព័ន្ធរូបិយប័ណ្ណទ្វេ (Dual Currency: USD $ & KHR ៛)
- បង្ហាញតម្លៃជាដុល្លារ (`$`) និងរៀល (`៛`) ក្នុងពេលតែមួយ តាមអត្រាប្តូរប្រាក់ `1 USD = 4,100 KHR`។

### 🇰🇭 ៥. អក្សរខ្មែរស្រស់ស្អាត (Typography)
- ប្រើប្រាស់ពុម្ពអក្សរ **Kantumruy Pro** ពី Google Fonts សម្រាប់ការបង្ហាញអក្សរខ្មែរច្បាស់ស្អាតគ្រប់ទំហំអេក្រង់។

---

## 🏗️ ស្ថាបត្យកម្មប្រព័ន្ធ (Project Architecture)

```text
Project-Final/
├── flutter_app/                    # កម្មវិធី Flutter Frontend (Mobile + Web + Desktop)
│   ├── lib/
│   │   ├── main.dart               # App Entrypoint & ProviderScope
│   │   ├── app/
│   │   │   ├── app.dart            # MaterialApp.router, AppTheme & Localization
│   │   │   └── router/             # GoRouter Configuration គ្រប់ Route ទាំងអស់
│   │   ├── core/
│   │   │   ├── config/             # AppConfig (Local Dev API / Cloud API flags)
│   │   │   ├── network/            # DioClient ជាមួយ AuthInterceptor & LogInterceptor
│   │   │   ├── storage/            # SecureStorageService (Mobile SecureStorage / Web localStorage)
│   │   │   └── theme/              # Kantumruy Pro Font & App Colors
│   │   ├── features/
│   │   │   ├── auth/               # Customer Login, Register, OTP Verification, Profile Sync
│   │   │   ├── catalog/            # Categories, Dishes Grid, Search, Riverpod
│   │   │   ├── cart/               # Cart State, Quantity Update, Promo Code Engine
│   │   │   ├── checkout/           # Delivery Address, Bakong KHQR Payment, Order Success
│   │   │   ├── home/               # Home Screen & Featured Dishes
│   │   │   ├── orders/             # Order Tracking Timeline & History
│   │   │   ├── product_detail/     # Dish Details, Spice Levels, Add-to-Cart
│   │   │   ├── profile/            # Customer Profile, Avatar Upload & Store Info
│   │   │   ├── splash/             # Splash Screen
│   │   │   └── wishlist/           # Saved Favorite Dishes
│   │   └── shared/
│   │       ├── models/             # Money Dual Currency Helper ($ & ៛), etc.
│   │       └── widgets/            # ProfileAvatarImage, MainShell, Shared Widgets
│   └── pubspec.yaml
│
├── backend/                        # Node.js Express + Firebase Cloud Firestore REST API
│   ├── src/
│   │   ├── config/                 # Env config & Firebase Admin SDK (Firestore)
│   │   ├── controllers/            # Auth, Catalog, Orders, Payments, Promos, Admin
│   │   ├── middleware/             # JWT Auth, Admin RBAC/CSRF, Rate Limiting
│   │   ├── routes/                 # Express API Route Definitions
│   │   ├── scripts/seed.js         # Seed Categories, Dishes, Promos, Admin Users
│   │   └── utils/                  # Cache, KHQR, Mailer
│   ├── tests/api.test.js           # Node.js API Contract Tests
│   └── README.md                   # ការណែនាំលម្អិតសម្រាប់ Backend & Firebase Setup
│
├── admin_panel/                    # React + TypeScript + Vite Admin Dashboard
│   ├── src/
│   └── package.json
│
├── CONTRIBUTING.md                 # ការណែនាំលម្អិតសម្រាប់ការធ្វើការជាក្រុម
└── README.md                       # ឯកសារណែនាំទូទៅនៃគម្រោង
```

---

## ⚡ របៀបដំណើរការ (Quick Start Guide)

### ១. Clone គម្រោង
```bash
git clone https://github.com/Vatana007/App-ECommerce-Flutter.git
cd App-ECommerce-Flutter
```

### ២. ដំណើរការ Local Backend (Node.js + Firebase Firestore)
នៅក្នុង Dev Mode, `flutter_app` ចង្អុលទៅ Local Backend (`http://localhost:5000/api` ឬ `http://10.0.2.2:5000/api` លើ Android Emulator) ជាលំនាំដើម (មើល [backend/README.md](backend/README.md) សម្រាប់ការបង្កើត `serviceAccountKey.json` និង `.env`)៖
```bash
cd backend
npm install
npm run seed   # ដំណើរការម្តងដំបូងដើម្បីបញ្ចូលទិន្នន័យទៅ Firestore
npm run dev    # បើក Server នៅ http://localhost:5000
```

### ៣. ដំណើរការ Flutter App
ចូលទៅកាន់ folder `flutter_app` រួចដំឡើង dependencies៖
```bash
cd flutter_app
flutter pub get
```

#### ជម្រើស A: ដំណើរការជាមួយ Local Backend
```bash
flutter run -d chrome    # Web Browser
flutter run -d android   # Android Emulator ឬទូរស័ព្ទពិត
flutter run -d windows   # Windows Desktop
```

#### ជម្រើស B: ដំណើរការជាមួយ Cloud Backend (Render)
```bash
flutter run -d chrome --dart-define=USE_CLOUD_API=true
# ឬកំណត់ URL ផ្ទាល់៖
flutter run -d chrome --dart-define=API_BASE_URL=https://e-restaurant-uk4w.onrender.com/api
```

### ៤. ដំណើរការ Admin Panel (Optional)
```bash
cd admin_panel
npm install
npm run dev
```

---

## 🤝 យុទ្ធសាស្ត្រធ្វើការជាក្រុម (Teamwork & Git Strategy)

យើងប្រើប្រាស់ទម្រង់ **Git Flow Simplified** ដើម្បីធានាភាពស្អាតនៃ Branch និងជៀសវាង Merge Conflict៖

```mermaid
gitGraph
   commit id: "Initial Release"
   branch develop
   checkout develop
   commit id: "Teamwork Base"
   branch feature/order-history
   checkout feature/order-history
   commit id: "Build UI"
   commit id: "Integrate API"
   checkout develop
   merge feature/order-history id: "PR Merged"
   checkout main
   merge develop id: "Production Release"
```

### 🌿 ស្តង់ដារ Branch
* **`main` (Production):** កូដផ្លូវការដែលបានតេស្តចប់សព្វគ្រប់ គ្មាន Error។
* **`develop` (Integration):** មែកធាងមេសម្រាប់ក្រុមការងារទាំងអស់ទាញយក និងបញ្ចូលកូដរួម។
* **`feature/<name>`:** មែកធាងសម្រាប់សរសេរមុខងារថ្មី (ឧ. `feature/user-profile`)។
* **`fix/<name>`:** មែកធាងសម្រាប់ជួសជុលបញ្ហា (ឧ. `fix/cart-calculation`)។

> 📖 សូមអានបន្ថែមក្នុង [CONTRIBUTING.md](CONTRIBUTING.md) សម្រាប់ច្បាប់នៃការធ្វើការជាក្រុម។

---

## 📡 បញ្ជី API Endpoints (Backend API)

| Method | Endpoint | មុខងារ |
|---|---|---|
| `GET` | `/api/health` | ពិនិត្យស្ថានភាព Server & Cloud Firestore |
| `GET` | `/api/categories` | បញ្ជីប្រភេទម្ហូបទាំងអស់ |
| `GET` | `/api/dishes` | បញ្ជីមុខម្ហូប (គាំទ្រ `limit`, `cursor`, `category_id`, `search`, `featured`) |
| `GET` | `/api/dishes/:id` | ព័ត៌មានលម្អិតនៃមុខម្ហូបមួយ |
| `POST` | `/api/auth/customer/register` | ចុះឈ្មោះគណនីអតិថិជនថ្មី និងផ្ញើ OTP |
| `POST` | `/api/auth/customer/verify` | ផ្ទៀងផ្ទាត់លេខកូដ OTP ៦ ខ្ទង់ |
| `POST` | `/api/auth/customer/resend` | ស្នើសុំផ្ញើលេខកូដ OTP ថ្មី |
| `POST` | `/api/auth/customer/login` | ចូលប្រើប្រាស់សម្រាប់អតិថិជន |
| `GET` | `/api/auth/customer/me` | ទាញយកព័ត៌មានគណនីបច្ចុប្បន្ន *(Bearer JWT)* |
| `PUT` | `/api/auth/customer/profile` | កែប្រែឈ្មោះ, លេខទូរស័ព្ទ, អាសយដ្ឋាន និង `avatar` *(Bearer JWT)* |
| `POST` | `/api/promos/validate` | ផ្ទៀងផ្ទាត់កូដបញ្ចុះតម្លៃ |
| `POST` | `/api/payments/bakong/generate` | បង្កើត Bakong KHQR String & QR |
| `POST` | `/api/payments/bakong/check-md5` | ផ្ទៀងផ្ទាត់ស្ថានភាពទូទាត់ KHQR តាម MD5 |
| `POST` | `/api/orders` | បង្កើត Order ថ្មី |
| `GET` | `/api/orders/my-orders` | ទាញយកប្រវត្តិ Order របស់អតិថិជន *(Bearer JWT)* |
| `GET` | `/api/orders/:id` | តាមដានស្ថានភាព Order |
| `GET` | `/images/foods/:filename` | ទាញយករូបភាពម្ហូប Static |

---

## 🎁 កូដប្រូម៉ូសិនសាកល្បង (Seeded Promo Codes)

យោងតាម `backend/src/scripts/seed.js`៖

| កូដ (Promo Code) | ការបញ្ចុះតម្លៃ | លក្ខខណ្ឌ |
|---|---|---|
| `PHUM10` | បញ្ចុះតម្លៃ **10%** | គ្មានលក្ខខណ្ឌចំណាយអប្បបរមា (`$0`) |
| `KHMER20` | បញ្ចុះតម្លៃ **20%** | សម្រាប់ការកុម្ម៉ង់ចាប់ពី `$5.00` ឡើងទៅ |
| `FREESHIP` | បញ្ចុះតម្លៃថេរ **$3.00** | គ្មានលក្ខខណ្ឌចំណាយអប្បបរមា (`$0`) |

---

## 🧪 ការធ្វើតេស្ត (Running Tests)

```bash
# តេស្ត Backend API Contracts
cd backend
npm test

# តេស្ត Flutter App
cd flutter_app
flutter analyze
flutter test
```

---

## 👥 សមាជិកក្រុមការងារ (Development Team)

គម្រោងនេះត្រូវបានរួមគ្នាស្រាវជ្រាវ និងអភិវឌ្ឍដោយក្រុមនិស្សិតឆ្នាំទី ៤ (Year 4 Engineering Team)៖

| ល.រ (No.) | ឈ្មោះសមាជិក (Team Member) | តួនាទី / ទំនួលខុសត្រូវ (Role & Responsibilities) |
|:---:|---|---|
| **១** | **HIM Lihour** | Full-Stack Integration & Cloud Backend Architecture |
| **២** | **VUTH Vatana** | Flutter Mobile/Web Core & State Management (Riverpod) |
| **៣** | **LORN Sovannarorth** | UI/UX Design System & Product Catalog Engine |
| **៤** | **REAM Rithy** | Payment Integration (NBC Bakong KHQR) & Order Engine |

---

## 📄 អាជ្ញាប័ណ្ណ (License)

គម្រោងនេះត្រូវបានបង្កើតឡើងសម្រាប់គោលបំណងសិក្សា និងស្រាវជ្រាវ (Year 4 Final Project)។ រក្សាសិទ្ធិគ្រប់យ៉ាងដោយក្រុមការងារ **ភោជនីយដ្ឋាន ភូមិយើង**។
