import type { Exercise } from './types';

// Built-in reference library (not user data). Aliases are matched after Arabic normalization
// (أإآ→ا, ى→ي, ة→ه), so write them normalized.
const E = (id: string, name: string, nameAr: string, muscle: string, equipment: string, aliases: string[], defaultRest = 90): Exercise =>
  ({ id: 'ex-' + id, name, nameAr, muscle, equipment, aliases, defaultRest });

export const EXERCISE_LIBRARY: Exercise[] = [
  E('bench', 'Bench Press', 'بنش برس', 'chest', 'barbell', ['بنش', 'بينش', 'بنش برس', 'بنش مستوي', 'bench', 'bench press'], 120),
  E('incline-bench', 'Incline Bench Press', 'بنش عالي', 'chest', 'barbell', ['انكلاين', 'انكلين', 'بنش عالي', 'incline', 'incline bench'], 120),
  E('decline-bench', 'Decline Bench Press', 'بنش واطي', 'chest', 'barbell', ['دكلاين', 'بنش واطي', 'decline'], 120),
  E('db-press', 'Dumbbell Press', 'دمبل برس', 'chest', 'dumbbell', ['دمبل برس', 'بنش دمبل', 'dumbbell press'], 90),
  E('fly', 'Chest Fly', 'تفتيح', 'chest', 'machine', ['تفتيح', 'فلاي', 'بيك دك', 'بك دك', 'fly', 'pec deck'], 60),
  E('crossover', 'Cable Crossover', 'كروس اوفر', 'chest', 'cable', ['كروس', 'كروس اوفر', 'crossover'], 60),
  E('pushup', 'Push-up', 'ضغط', 'chest', 'bodyweight', ['ضغط', 'بوش اب', 'push up', 'pushup', 'pushups'], 60),
  E('dips', 'Dips', 'متوازي', 'chest', 'bodyweight', ['متوازي', 'ديبس', 'dips'], 90),
  E('squat', 'Back Squat', 'سكوات', 'legs', 'barbell', ['سكوات', 'اسكوات', 'سكوت', 'squat', 'squats'], 150),
  E('deadlift', 'Deadlift', 'ديدليفت', 'back', 'barbell', ['ديدليفت', 'ديد ليفت', 'دد ليفت', 'deadlift'], 180),
  E('rdl', 'Romanian Deadlift', 'روماني ديدليفت', 'legs', 'barbell', ['روماني', 'rdl', 'romanian'], 120),
  E('leg-press', 'Leg Press', 'ليج برس', 'legs', 'machine', ['ليج برس', 'دفع رجل', 'leg press'], 120),
  E('leg-ext', 'Leg Extension', 'رفرفة أمامي', 'legs', 'machine', ['رفرفه امامي', 'ليج اكستنشن', 'leg extension'], 60),
  E('leg-curl', 'Leg Curl', 'رفرفة خلفي', 'legs', 'machine', ['رفرفه خلفي', 'ليج كيرل', 'leg curl'], 60),
  E('lunge', 'Lunges', 'لانجز', 'legs', 'dumbbell', ['لانجز', 'لانج', 'طعن', 'lunges', 'lunge'], 90),
  E('hip-thrust', 'Hip Thrust', 'هيب ثرست', 'glutes', 'barbell', ['هيب ثرست', 'hip thrust'], 90),
  E('calf', 'Calf Raise', 'سمانة', 'legs', 'machine', ['سمانه', 'كالف', 'calf', 'calf raise'], 45),
  E('ohp', 'Overhead Press', 'شولدر برس', 'shoulders', 'barbell', ['شولدر برس', 'شولدر', 'اوفرهيد', 'اوفر هيد', 'كتف بالبار', 'shoulder press', 'overhead press', 'ohp'], 120),
  E('lateral', 'Lateral Raise', 'رفرفة جانبي', 'shoulders', 'dumbbell', ['رفرفه جانبي', 'لاترال', 'جانبي', 'lateral raise', 'lateral'], 60),
  E('face-pull', 'Face Pull', 'فيس بول', 'shoulders', 'cable', ['فيس بول', 'face pull'], 60),
  E('shrug', 'Shrugs', 'ترابيس', 'shoulders', 'dumbbell', ['ترابيس', 'شرج', 'shrug', 'shrugs'], 60),
  E('pulldown', 'Lat Pulldown', 'سحب عالي', 'back', 'cable', ['سحب عالي', 'لات', 'لات بول داون', 'pulldown', 'lat pulldown'], 90),
  E('seated-row', 'Seated Cable Row', 'سحب أرضي', 'back', 'cable', ['سحب ارضي', 'سيتد رو', 'seated row', 'cable row'], 90),
  E('bb-row', 'Barbell Row', 'باربل رو', 'back', 'barbell', ['باربل رو', 'بنت اوفر', 'رو بالبار', 'barbell row', 'bent over row'], 90),
  E('db-row', 'Dumbbell Row', 'دمبل رو', 'back', 'dumbbell', ['دمبل رو', 'منشار', 'dumbbell row'], 90),
  E('pullup', 'Pull-up', 'عقلة', 'back', 'bodyweight', ['عقله', 'بول اب', 'pull up', 'pullup', 'pullups', 'chin up'], 90),
  E('curl', 'Biceps Curl', 'بايسبس', 'arms', 'dumbbell', ['بايسبس', 'باي', 'كيرل', 'biceps', 'bicep curl', 'curl'], 60),
  E('hammer', 'Hammer Curl', 'هامر', 'arms', 'dumbbell', ['هامر', 'hammer', 'hammer curl'], 60),
  E('pushdown', 'Triceps Pushdown', 'ترايسبس', 'arms', 'cable', ['ترايسبس', 'تراي', 'بوش داون', 'triceps', 'tricep', 'pushdown'], 60),
  E('skull', 'Skull Crusher', 'سكل كراشر', 'arms', 'barbell', ['سكل كراشر', 'فرنساوي', 'skull crusher'], 60),
  E('crunch', 'Crunches', 'بطن', 'core', 'bodyweight', ['بطن', 'كرانش', 'crunch', 'crunches', 'abs'], 45),
  E('plank', 'Plank', 'بلانك', 'core', 'bodyweight', ['بلانك', 'plank'], 45),
];

export const MUSCLES: Record<string, [string, string]> = {
  chest: ['صدر', 'Chest'], back: ['ضهر', 'Back'], legs: ['رجل', 'Legs'], glutes: ['جلوتس', 'Glutes'],
  shoulders: ['كتف', 'Shoulders'], arms: ['دراع', 'Arms'], core: ['بطن', 'Core'], other: ['أخرى', 'Other'],
};
export const EQUIPMENT: Record<string, [string, string]> = {
  barbell: ['بار', 'Barbell'], dumbbell: ['دمبل', 'Dumbbell'], machine: ['جهاز', 'Machine'],
  cable: ['كابل', 'Cable'], bodyweight: ['وزن الجسم', 'Bodyweight'], other: ['أخرى', 'Other'],
};
