export type L3 = { fr: string; en: string; ar: string };
export type Cond = { field: string; equals?: string; notEquals?: string; in?: string[]; notIn?: string[] };
export type Field = {
  key: string; type: "text" | "textarea" | "number" | "date" | "select" | "multiselect" | "checkbox" | "file";
  label: L3; help?: L3; required?: boolean; options?: { value: string; label: string }[]; optionsFrom?: "institutions";
  showIf?: Cond; sensitive?: boolean; expires?: boolean;
  validation?: { min?: number; max?: number; minLength?: number; maxLength?: number; pattern?: string; patternMessage?: string; minAge?: number };
};
export type Section = { id: string; title: L3; fields: Field[] };
export type FormSchema = { sections: Section[] };
const l = (fr: string, en: string, ar: string): L3 => ({ fr, en, ar });
const COMPANY = ["sarl", "eurl", "spa", "snc"];
const WILAYAS = ["Adrar","Chlef","Laghouat","Oum El Bouaghi","Batna","Béjaïa","Biskra","Béchar","Blida","Bouira","Tamanrasset","Tébessa","Tlemcen","Tiaret","Tizi Ouzou","Alger","Djelfa","Jijel","Sétif","Saïda","Skikda","Sidi Bel Abbès","Annaba","Guelma","Constantine","Médéa","Mostaganem","M'Sila","Mascara","Ouargla","Oran","El Bayadh","Illizi","Bordj Bou Arréridj","Boumerdès","El Tarf","Tindouf","Tissemsilt","El Oued","Khenchela","Souk Ahras","Tipaza","Mila","Aïn Defla","Naâma","Aïn Témouchent","Ghardaïa","Relizane","Timimoun","Bordj Badji Mokhtar","Ouled Djellal","Béni Abbès","In Salah","In Guezzam","Touggourt","Djanet","El M'Ghair","El Meniaa"].map((w) => ({ value: w, label: w }));
const opt = (...p: [string, string][]) => p.map(([value, label]) => ({ value, label }));

/** Default KYB form. Patterns are indicative format checks (subject to verification against official registries). */
export const DEFAULT_FORM: FormSchema = { sections: [
  { id: "person", title: l("Représentant légal", "Legal representative", "الممثل القانوني"), fields: [
    { key: "first_name", type: "text", required: true, label: l("Prénom", "First name", "الاسم"), validation: { maxLength: 80 } },
    { key: "last_name", type: "text", required: true, label: l("Nom", "Last name", "اللقب"), validation: { maxLength: 80 } },
    { key: "dob", type: "date", required: true, label: l("Date de naissance", "Date of birth", "تاريخ الميلاد"), validation: { minAge: 18 } },
    { key: "nationality", type: "select", required: true, label: l("Nationalité", "Nationality", "الجنسية"), options: opt(["DZ", "Algérienne"], ["other", "Autre"]) },
    { key: "phone", type: "text", required: true, label: l("Téléphone", "Phone", "الهاتف"), help: l("Format 05/06/07… ou +213…", "Format 05/06/07… or +213…", "الصيغة 05/06/07… أو +213…"), validation: { pattern: "^(\\+213|0)[567]\\d{8}$", patternMessage: "Numéro algérien invalide" } },
    { key: "address", type: "textarea", required: true, label: l("Adresse résidentielle", "Residential address", "عنوان الإقامة"), validation: { maxLength: 300 } },
  ] },
  { id: "business", title: l("Entreprise", "Business", "المؤسسة"), fields: [
    { key: "legal_name", type: "text", required: true, label: l("Dénomination légale", "Legal name", "التسمية القانونية") },
    { key: "trade_name", type: "text", label: l("Nom commercial", "Trade name", "الاسم التجاري") },
    { key: "business_type", type: "select", required: true, label: l("Forme juridique", "Legal structure", "الشكل القانوني"), options: opt(["sarl", "SARL"], ["eurl", "EURL"], ["spa", "SPA"], ["snc", "SNC"], ["entreprise_individuelle", "Entreprise individuelle"], ["auto_entrepreneur", "Auto-entrepreneur"], ["association", "Association"]) },
    { key: "rc_number", type: "text", required: true, label: l("N° registre du commerce", "Commercial register no.", "رقم السجل التجاري"), showIf: { field: "business_type", notEquals: "association" }, sensitive: true, validation: { maxLength: 30 } },
    { key: "nif", type: "text", required: true, label: l("NIF", "NIF (tax ID)", "رقم التعريف الجبائي"), sensitive: true, validation: { pattern: "^\\d{15}$", patternMessage: "15 chiffres attendus" } },
    { key: "nis", type: "text", label: l("NIS", "NIS (statistical ID)", "رقم التعريف الإحصائي"), sensitive: true, validation: { pattern: "^\\d{15}$", patternMessage: "15 chiffres attendus" } },
    { key: "business_address", type: "textarea", required: true, label: l("Adresse de l’entreprise", "Business address", "عنوان المؤسسة"), validation: { maxLength: 300 } },
    { key: "wilaya", type: "select", required: true, label: l("Wilaya", "Wilaya", "الولاية"), options: WILAYAS },
    { key: "industry", type: "select", required: true, label: l("Secteur", "Industry", "القطاع"), options: opt(["retail", "Commerce de détail"], ["electronics", "Électronique"], ["fashion", "Mode"], ["services", "Services"], ["digital", "Produits numériques"], ["food", "Alimentation"], ["other", "Autre"]) },
    { key: "website", type: "text", label: l("Site web", "Website", "الموقع الإلكتروني"), validation: { pattern: "^https?://[^\\s]+$", patternMessage: "URL http(s) attendue" } },
    { key: "est_monthly_revenue", type: "number", required: true, label: l("Chiffre d’affaires mensuel estimé (DZD)", "Estimated monthly revenue (DZD)", "رقم الأعمال الشهري المقدر (دج)"), validation: { min: 0, max: 100000000000 } },
    { key: "est_tx_volume", type: "number", required: true, label: l("Transactions mensuelles estimées", "Estimated monthly transactions", "عدد المعاملات الشهرية المقدر"), validation: { min: 0, max: 100000000 } },
    { key: "avg_order_value", type: "number", required: true, label: l("Panier moyen (DZD)", "Average order value (DZD)", "متوسط قيمة الطلب (دج)"), validation: { min: 0 } },
    { key: "products", type: "textarea", required: true, label: l("Produits / services vendus", "Products / services sold", "المنتجات / الخدمات"), validation: { maxLength: 1000 } },
  ] },
  { id: "ubo", title: l("Bénéficiaires effectifs", "Beneficial owners", "المستفيدون الفعليون"), fields: [
    { key: "ubo_list", type: "textarea", required: true, label: l("Associés / bénéficiaires effectifs (nom, % de détention)", "Owners / beneficial owners (name, % ownership)", "الشركاء / المستفيدون (الاسم، نسبة الملكية)"), showIf: { field: "business_type", in: COMPANY }, validation: { maxLength: 1500 } },
    { key: "sole_owner", type: "checkbox", required: true, label: l("Je confirme être le seul propriétaire effectif", "I confirm I am the sole beneficial owner", "أؤكد أنني المالك الفعلي الوحيد"), showIf: { field: "business_type", in: ["entreprise_individuelle", "auto_entrepreneur"] } },
  ] },
  { id: "bank", title: l("Informations bancaires", "Banking", "المعلومات البنكية"), fields: [
    { key: "bank", type: "select", required: true, label: l("Établissement financier", "Financial institution", "المؤسسة المالية"), optionsFrom: "institutions" },
    { key: "account_holder", type: "text", required: true, label: l("Titulaire du compte", "Account holder", "صاحب الحساب") },
    { key: "rib", type: "text", required: true, label: l("RIB (20 chiffres)", "RIB (20 digits)", "RIB (20 رقمًا)"), sensitive: true, validation: { pattern: "^\\d{20}$", patternMessage: "20 chiffres attendus" } },
    { key: "ccp", type: "text", label: l("CCP (si applicable)", "CCP (if applicable)", "CCP (إن وجد)"), sensitive: true, validation: { maxLength: 20 } },
  ] },
  { id: "docs", title: l("Documents", "Documents", "الوثائق"), fields: [
    { key: "doc_id_card", type: "file", required: true, expires: true, label: l("Carte nationale d’identité (recto/verso)", "National ID card", "بطاقة التعريف الوطنية") },
    { key: "doc_passport", type: "file", required: true, expires: true, label: l("Passeport", "Passport", "جواز السفر"), showIf: { field: "nationality", notEquals: "DZ" } },
    { key: "doc_register", type: "file", required: true, label: l("Registre du commerce", "Commercial register", "السجل التجاري"), showIf: { field: "business_type", notEquals: "association" } },
    { key: "doc_tax", type: "file", required: true, label: l("Attestation d’immatriculation fiscale", "Tax registration document", "شهادة التسجيل الجبائي") },
    { key: "doc_statutes", type: "file", required: true, label: l("Statuts de la société", "Company statutes", "القانون الأساسي"), showIf: { field: "business_type", in: COMPANY } },
    { key: "doc_ubo", type: "file", label: l("Justificatif des bénéficiaires effectifs", "Beneficial ownership document", "وثيقة المستفيدين الفعليين"), showIf: { field: "business_type", in: COMPANY } },
    { key: "doc_address", type: "file", required: true, expires: true, label: l("Justificatif de domicile", "Proof of address", "إثبات العنوان") },
    { key: "doc_bank", type: "file", required: true, label: l("Attestation bancaire / RIB", "Bank certificate / RIB", "شهادة بنكية / RIB") },
  ] },
  { id: "terms", title: l("Déclarations", "Declarations", "الإقرارات"), fields: [
    { key: "consent", type: "checkbox", required: true, label: l("Je certifie l’exactitude des informations et consens à leur traitement aux fins de vérification (KYB/LCB-FT).", "I certify the information is accurate and consent to its processing for verification (KYB/AML).", "أصرّح بصحة المعلومات وأوافق على معالجتها لأغراض التحقق.") },
  ] },
] };
