// Category metadata + Egyptian Arabic / English keywords used by the offline parser.
// Keywords are written in normalized form (ا not أ/إ/آ, ي not ى, ه not ة).

export interface CategoryDef { key: string; ar: string; en: string; icon: string; keywords: string[] }

export const EXPENSE_CATEGORIES: CategoryDef[] = [
  { key: 'food', ar: 'أكل ومشروبات', en: 'Food & Drinks', icon: '◔', keywords: ['اكل', 'غدا', 'غدي', 'غداء', 'عشا', 'عشاء', 'فطار', 'فطور', 'سوبرماركت', 'سوبر ماركت', 'بقاله', 'خضار', 'فاكهه', 'لحمه', 'فراخ', 'عيش', 'مشروبات', 'حاجه ساقعه', 'بيبسي', 'مايه معدنيه', 'جروسري', 'سناكس', 'حلويات', 'food', 'groceries', 'grocery', 'lunch', 'dinner', 'breakfast', 'snacks'] },
  { key: 'restaurants', ar: 'مطاعم', en: 'Restaurants', icon: '◑', keywords: ['مطعم', 'مطاعم', 'ريستورانت', 'دليفري', 'ديليفري', 'طلبات', 'اوردر', 'كافيه', 'كوفي', 'قهوه', 'ستاربكس', 'كنتاكي', 'ماك', 'ماكدونالدز', 'بيتزا', 'برجر', 'شاورما', 'كشري', 'فول وطعميه', 'restaurant', 'restaurants', 'cafe', 'coffee', 'delivery', 'talabat', 'pizza', 'burger'] },
  { key: 'transport', ar: 'مواصلات', en: 'Transportation', icon: '◐', keywords: ['مواصلات', 'اوبر', 'كريم', 'تاكسي', 'ميكروباص', 'مترو', 'توكتوك', 'اتوبيس', 'باص', 'ركنه', 'باركنج', 'جراج', 'كارته', 'سويفل', 'اندرايف', 'uber', 'careem', 'taxi', 'metro', 'bus', 'parking', 'transport', 'indrive'] },
  { key: 'fuel', ar: 'بنزين', en: 'Fuel', icon: '◒', keywords: ['بنزين', 'بنزينه', 'سولار', 'تفويل', 'غاز طبيعي', 'fuel', 'gas', 'petrol', 'gasoline'] },
  { key: 'car', ar: 'العربية', en: 'Car', icon: '◓', keywords: ['صيانه', 'ميكانيكي', 'غسيل العربيه', 'غسيل عربيه', 'كاوتش', 'زيت', 'ترخيص', 'service', 'car wash', 'maintenance'] },
  { key: 'shopping', ar: 'تسوق', en: 'Shopping', icon: '◇', keywords: ['شوبينج', 'هدوم', 'لبس', 'جزمه', 'كوتشي', 'تيشيرت', 'بنطلون', 'امازون', 'نون', 'موبايل جديد', 'shopping', 'clothes', 'amazon', 'noon'] },
  { key: 'family', ar: 'العيلة', en: 'Family', icon: '◈', keywords: ['العيله', 'عيله', 'ماما', 'بابا', 'امي', 'ابويا', 'اخويا', 'اختي', 'مصروف البيت', 'البيت', 'مراتي', 'جوزي', 'الولاد', 'family', 'mom', 'dad', 'home'] },
  { key: 'entertainment', ar: 'ترفيه', en: 'Entertainment', icon: '✦', keywords: ['سينما', 'فيلم', 'نتفليكس', 'شاهد', 'سبوتيفاي', 'خروجه', 'فسحه', 'بلايستيشن', 'العاب', 'جيمز', 'ماتش', 'حفله', 'cinema', 'movie', 'netflix', 'spotify', 'games', 'playstation', 'concert'] },
  { key: 'health', ar: 'جيم وصحة', en: 'Gym & Health', icon: '✚', keywords: ['جيم', 'اشتراك الجيم', 'دكتور', 'كشف', 'دوا', 'ادويه', 'صيدليه', 'بروتين', 'مكملات', 'كرياتين', 'تحاليل', 'اشعه', 'اسنان', 'gym', 'doctor', 'pharmacy', 'medicine', 'protein', 'supplements'] },
  { key: 'bills', ar: 'فواتير', en: 'Bills', icon: '▤', keywords: ['فاتوره', 'فواتير', 'كهربا', 'كهرباء', 'نور', 'فاتوره الميه', 'غاز', 'نت', 'انترنت', 'راوتر', 'تليفون', 'موبايل', 'رصيد', 'كارت شحن', 'باقه', 'اشتراك', 'ايجار', 'bill', 'bills', 'electricity', 'internet', 'rent', 'phone', 'subscription'] },
  { key: 'installments', ar: 'أقساط', en: 'Installments', icon: '▥', keywords: ['قسط', 'اقساط', 'القسط', 'installment', 'installments', 'loan'] },
  { key: 'travel', ar: 'سفر', en: 'Travel', icon: '✈', keywords: ['سفر', 'سفريه', 'طياره', 'طيران', 'فندق', 'تذكره', 'تذاكر', 'رحله', 'الساحل', 'travel', 'flight', 'hotel', 'trip'] },
  { key: 'other', ar: 'أخرى', en: 'Other', icon: '○', keywords: [] },
];

export const INCOME_CATEGORIES: CategoryDef[] = [
  { key: 'salary', ar: 'مرتب', en: 'Salary', icon: '▲', keywords: ['مرتب', 'المرتب', 'راتب', 'قبضت', 'salary', 'paycheck'] },
  { key: 'freelance', ar: 'شغل حر', en: 'Freelance', icon: '△', keywords: ['فريلانس', 'مشروع', 'شغلانه', 'عميل', 'freelance', 'client', 'project'] },
  { key: 'bonus', ar: 'بونص', en: 'Bonus', icon: '✧', keywords: ['بونص', 'مكافاه', 'حافز', 'bonus'] },
  { key: 'gift', ar: 'هدية', en: 'Gift', icon: '❖', keywords: ['هديه', 'عيديه', 'gift'] },
  { key: 'income_other', ar: 'دخل آخر', en: 'Other income', icon: '○', keywords: [] },
];

export const ALL_CATEGORIES = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];

export function catLabel(key: string, lang: 'ar' | 'en' = 'ar'): string {
  const c = ALL_CATEGORIES.find((x) => x.key === key);
  return c ? (lang === 'ar' ? c.ar : c.en) : key;
}
export function catIcon(key: string): string {
  return ALL_CATEGORIES.find((x) => x.key === key)?.icon ?? '○';
}

export const TASK_CATEGORIES: { key: string; ar: string; en: string; keywords: string[] }[] = [
  { key: 'personal', ar: 'شخصي', en: 'Personal', keywords: [] },
  { key: 'work', ar: 'شغل', en: 'Work', keywords: ['شغل', 'الشغل', 'ميتنج', 'اجتماع', 'مدير', 'تقرير', 'ايميل', 'العميل', 'work', 'meeting', 'email', 'report', 'client'] },
  { key: 'family', ar: 'العيلة', en: 'Family', keywords: ['ماما', 'بابا', 'امي', 'ابويا', 'اخويا', 'اختي', 'العيله', 'جدتي', 'جدي', 'خالتي', 'عمي', 'مراتي', 'family', 'mom', 'dad'] },
  { key: 'health', ar: 'صحة', en: 'Health', keywords: ['دكتور', 'دوا', 'تحاليل', 'جيم', 'اسنان', 'doctor', 'medicine', 'dentist', 'gym'] },
  { key: 'shopping', ar: 'مشتريات', en: 'Shopping', keywords: ['اشتري', 'اجيب', 'شراء', 'السوبرماركت', 'الحاجات', 'buy', 'shopping', 'groceries'] },
  { key: 'other', ar: 'أخرى', en: 'Other', keywords: [] },
];

export const GOAL_CATEGORIES: { key: string; ar: string; en: string }[] = [
  { key: 'fitness', ar: 'لياقة', en: 'Fitness' },
  { key: 'financial', ar: 'فلوس', en: 'Financial' },
  { key: 'personal', ar: 'تطوير شخصي', en: 'Personal development' },
  { key: 'reading', ar: 'قراءة', en: 'Reading' },
  { key: 'travel', ar: 'سفر', en: 'Travel' },
  { key: 'other', ar: 'أخرى', en: 'Other' },
];

// Habit templates with keyword groups for voice logging (e.g. "شربت مية" → water habit)
export const HABIT_TEMPLATES: { name: string; nameEn: string; icon: string; target: number; keywords: string[] }[] = [
  { name: 'الجيم', nameEn: 'Gym', icon: '◆', target: 1, keywords: ['جيم', 'اتمرنت', 'تمرين', 'gym', 'workout', 'trained'] },
  { name: 'شرب مياه', nameEn: 'Drink water', icon: '◌', target: 8, keywords: ['مياه', 'ميه', 'مايه', 'كوبايه ميه', 'water'] },
  { name: 'القراءة', nameEn: 'Reading', icon: '▯', target: 1, keywords: ['قريت', 'قرات', 'قراءه', 'قرايه', 'كتاب', 'read', 'reading'] },
  { name: 'المشي', nameEn: 'Walking', icon: '◍', target: 1, keywords: ['مشيت', 'مشي', 'تمشيت', 'walk', 'walked', 'walking'] },
  { name: 'النوم بدري', nameEn: 'Sleep on time', icon: '☾', target: 1, keywords: ['نمت بدري', 'نوم بدري', 'نمت في ميعادي', 'slept early', 'sleep on time'] },
  { name: 'الإطالة', nameEn: 'Stretching', icon: '⌇', target: 1, keywords: ['اطاله', 'استرتش', 'ستريتش', 'اتمطيت', 'stretch', 'stretching'] },
];
