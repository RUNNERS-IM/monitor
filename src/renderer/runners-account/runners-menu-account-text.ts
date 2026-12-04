export const MENU_ACCOUNT_TEXT = {
  ar: {
    checking: 'جارٍ التحقق من حساب RUNNERS…',
    failed: 'تعذّر التحقق من الحساب',
    retry: 'إعادة المحاولة',
    signIn: 'تسجيل الدخول بحساب RUNNERS',
    settings: 'إعدادات الحساب'
  },
  de: {
    checking: 'RUNNERS-Konto wird geprüft…',
    failed: 'Kontostatus konnte nicht geprüft werden',
    retry: 'Erneut prüfen',
    signIn: 'Mit RUNNERS-Konto anmelden',
    settings: 'Kontoeinstellungen'
  },
  en: {
    checking: 'Checking your RUNNERS account…',
    failed: 'Could not check your account status',
    retry: 'Check again',
    signIn: 'Sign in with your RUNNERS account',
    settings: 'Account settings'
  },
  es: {
    checking: 'Comprobando la cuenta de RUNNERS…',
    failed: 'No se pudo comprobar el estado de la cuenta',
    retry: 'Volver a comprobar',
    signIn: 'Iniciar sesión con tu cuenta de RUNNERS',
    settings: 'Ajustes de la cuenta'
  },
  fi: {
    checking: 'Tarkistetaan RUNNERS-tiliä…',
    failed: 'Tilin tilaa ei voitu tarkistaa',
    retry: 'Tarkista uudelleen',
    signIn: 'Kirjaudu RUNNERS-tilillä',
    settings: 'Tilin asetukset'
  },
  fr: {
    checking: 'Vérification du compte RUNNERS…',
    failed: 'Impossible de vérifier l’état du compte',
    retry: 'Réessayer',
    signIn: 'Se connecter avec un compte RUNNERS',
    settings: 'Paramètres du compte'
  },
  hi: {
    checking: 'RUNNERS खाता जाँचा जा रहा है…',
    failed: 'खाते की स्थिति नहीं जाँची जा सकी',
    retry: 'फिर जाँचें',
    signIn: 'RUNNERS खाते से साइन इन करें',
    settings: 'खाता सेटिंग'
  },
  id: {
    checking: 'Memeriksa akun RUNNERS…',
    failed: 'Status akun tidak dapat diperiksa',
    retry: 'Periksa lagi',
    signIn: 'Masuk dengan akun RUNNERS',
    settings: 'Pengaturan akun'
  },
  it: {
    checking: 'Verifica dell’account RUNNERS…',
    failed: 'Impossibile verificare lo stato dell’account',
    retry: 'Verifica di nuovo',
    signIn: 'Accedi con il tuo account RUNNERS',
    settings: 'Impostazioni account'
  },
  ja: {
    checking: 'RUNNERS アカウントを確認中…',
    failed: 'アカウントの状態を確認できませんでした',
    retry: '再確認',
    signIn: 'RUNNERS アカウントでログイン',
    settings: 'アカウント設定'
  },
  ko: {
    checking: 'RUNNERS 계정 확인 중…',
    failed: '계정 상태를 확인하지 못했습니다',
    retry: '다시 확인',
    signIn: 'RUNNERS 계정으로 로그인',
    settings: '계정 설정'
  },
  nl: {
    checking: 'RUNNERS-account wordt gecontroleerd…',
    failed: 'Accountstatus kon niet worden gecontroleerd',
    retry: 'Opnieuw controleren',
    signIn: 'Inloggen met je RUNNERS-account',
    settings: 'Accountinstellingen'
  },
  pl: {
    checking: 'Sprawdzanie konta RUNNERS…',
    failed: 'Nie udało się sprawdzić stanu konta',
    retry: 'Sprawdź ponownie',
    signIn: 'Zaloguj się na konto RUNNERS',
    settings: 'Ustawienia konta'
  },
  pt: {
    checking: 'A verificar a conta RUNNERS…',
    failed: 'Não foi possível verificar o estado da conta',
    retry: 'Verificar novamente',
    signIn: 'Entrar com a conta RUNNERS',
    settings: 'Definições da conta'
  },
  ru: {
    checking: 'Проверка аккаунта RUNNERS…',
    failed: 'Не удалось проверить состояние аккаунта',
    retry: 'Проверить ещё раз',
    signIn: 'Войти через аккаунт RUNNERS',
    settings: 'Настройки аккаунта'
  },
  th: {
    checking: 'กำลังตรวจสอบบัญชี RUNNERS…',
    failed: 'ตรวจสอบสถานะบัญชีไม่ได้',
    retry: 'ตรวจสอบอีกครั้ง',
    signIn: 'ลงชื่อเข้าใช้ด้วยบัญชี RUNNERS',
    settings: 'การตั้งค่าบัญชี'
  },
  tr: {
    checking: 'RUNNERS hesabı kontrol ediliyor…',
    failed: 'Hesap durumu kontrol edilemedi',
    retry: 'Tekrar kontrol et',
    signIn: 'RUNNERS hesabıyla oturum aç',
    settings: 'Hesap ayarları'
  },
  vi: {
    checking: 'Đang kiểm tra tài khoản RUNNERS…',
    failed: 'Không thể kiểm tra trạng thái tài khoản',
    retry: 'Kiểm tra lại',
    signIn: 'Đăng nhập bằng tài khoản RUNNERS',
    settings: 'Cài đặt tài khoản'
  },
  'zh-Hans': {
    checking: '正在检查 RUNNERS 账号…',
    failed: '无法检查账号状态',
    retry: '重新检查',
    signIn: '使用 RUNNERS 账号登录',
    settings: '账号设置'
  },
  'zh-Hant': {
    checking: '正在檢查 RUNNERS 帳號…',
    failed: '無法檢查帳號狀態',
    retry: '重新檢查',
    signIn: '使用 RUNNERS 帳號登入',
    settings: '帳號設定'
  }
} as const

export type MenuAccountLocale = keyof typeof MENU_ACCOUNT_TEXT
