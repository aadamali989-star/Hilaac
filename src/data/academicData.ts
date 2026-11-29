import type {
  FlashcardItem,
  HealthBook,
  LeaderboardEntry,
  StudyGroup,
} from '../types';
import type { QuizQuestion } from './clinicalData';

export interface LectureNoteSection {
  id: string;
  title: string;
  keyTakeaway: string;
  bullets: string[];
  clinicalPearl: string;
}

export interface SubjectModuleSpec {
  id: 'Pharmacology' | 'Anatomy & Physiology' | 'Microbiology' | 'Biochemistry';
  subtitle: string;
  targetMinutes: number;
  lectureNotes: LectureNoteSection[];
  quiz: QuizQuestion[];
}

export const academicModulesData: SubjectModuleSpec[] = [
  {
    id: 'Pharmacology',
    subtitle: 'Pharmacokinetics, Autonomic Signaling, Cardiovascular & Antimicrobial Therapeutics',
    targetMinutes: 60,
    lectureNotes: [
      {
        id: 'pharm-pk-pd',
        title: 'Lecture 1: Pharmacokinetics (ADME) & Therapeutic Index',
        keyTakeaway: 'Potency (EC50) measures concentration needed for 50% response; Efficacy (Emax) measures maximum clinical ceiling.',
        bullets: [
          'Absorption: Bioavailability (F) equals 100% for IV dosing; first-pass hepatic metabolism reduces oral bioavailability.',
          'Distribution: Volume of distribution (Vd) reflects drug partitioning into plasma vs extravascular tissues; albumin binding restricts free active drug.',
          'Metabolism: Phase I (CYP450 oxidation/reduction/hydrolysis) followed by Phase II (glucuronidation, sulfation, acetylation) for renal/biliary clearance.',
          'Therapeutic Index (TI = TD50 / ED50): Narrow-TI agents (Digoxin, Warfarin, Lithium, Theophylline, Vancomycin) require therapeutic drug monitoring.',
        ],
        clinicalPearl: 'Rifampicin and Carbamazepine are potent CYP450 inducers that accelerate metabolism of co-administered drugs like warfarin and oral contraceptives.',
      },
      {
        id: 'pharm-ans',
        title: 'Lecture 2: Autonomic Pharmacology — Cholinergic & Adrenergic Receptors',
        keyTakeaway: 'Sympathetic activation mobilizes cardiac and airway tone (β1/β2, α1); parasympathetic activation drives rest-and-digest secretions (M1–M3).',
        bullets: [
          'α1 Agonists (Phenylephrine): Vasoconstriction and mydriasis; α1 Blockers (Tamsulosin) relax prostatic/ureteral smooth muscle.',
          'β1 Receptors: ↑ heart rate and contractility; β1-selective blockers (Metoprolol, Atenolol) reduce myocardial oxygen demand.',
          'β2 Receptors: Bronchodilation and smooth muscle relaxation (Salbutamol/Albuterol for acute asthma relief).',
          'Cholinergic Toxicity (SLUDGE): Salivation, Lacrimation, Urination, Defecation, GI cramps, Emesis. Reversed with Atropine.',
        ],
        clinicalPearl: 'Anticholinergic excess produces "DRY AS BONE": dry mouth, flushed warm skin, mydriasis, urinary retention, and delirium.',
      },
    ],
    quiz: [
      {
        q: 'Which pharmacokinetic parameter compares drug safety by dividing median toxic dose (TD50) by median effective dose (ED50)?',
        opts: ['Therapeutic Index (TI)', 'First-pass extraction ratio', 'Zero-order clearance constant'],
        ans: 0,
        why: 'Therapeutic Index (TI = TD50 / ED50) quantifies the safety margin between effective and toxic doses.',
      },
      {
        q: 'Why must a bronchodilator inhaler (e.g., Salbutamol) be used BEFORE an inhaled corticosteroid?',
        opts: [
          'Bronchodilation opens airways first so the steroid penetrates deeper into the lungs',
          'Corticosteroids neutralize beta-2 receptors if given first',
          'It eliminates the need to rinse the mouth afterward',
        ],
        ans: 0,
        why: 'Opening narrowed bronchi first improves distal deposition of the anti-inflammatory corticosteroid; patients must still rinse and spit afterward to prevent oral thrush.',
      },
      {
        q: 'Which laboratory test monitors unfractionated Heparin therapy, and what is its specific antidote?',
        opts: ['aPTT; Protamine sulfate', 'PT/INR; Vitamin K', 'Serum creatinine; N-acetylcysteine'],
        ans: 0,
        why: 'Heparin is monitored with aPTT and reversed with Protamine sulfate; Warfarin is monitored with PT/INR and reversed with Vitamin K.',
      },
    ],
  },
  {
    id: 'Anatomy & Physiology',
    subtitle: 'Cardiovascular Hemodynamics, Respiratory Mechanics, Renal Nephron & Neuroanatomy',
    targetMinutes: 50,
    lectureNotes: [
      {
        id: 'ap-cardio',
        title: 'Lecture 1: Cardiac Cycle, Preload, Afterload & Starling Law',
        keyTakeaway: 'Cardiac Output (CO) = Heart Rate × Stroke Volume; preload, contractility, and afterload govern stroke volume.',
        bullets: [
          'Frank-Starling Mechanism: Increased venous return stretches ventricular myocytes, increasing sarcomere overlap and stroke volume up to physiological limits.',
          'Conduction Pathway: SA node (60–100 bpm) → AV node (0.1 s physiological delay) → Bundle of His → Left & Right bundle branches → Purkinje fibers.',
          'Coronary Perfusion: Left ventricular myocardium perfuses primarily during diastole; tachycardia shortens diastole and reduces coronary filling time.',
          'Venodilators (Nitrates) reduce preload; arteriolar vasodilators (Amlodipine, ACE inhibitors) reduce afterload.',
        ],
        clinicalPearl: 'In left-sided heart failure, elevated left atrial and pulmonary venous pressure causes orthopnea, paroxysmal nocturnal dyspnea, and crackles.',
      },
      {
        id: 'ap-renal-resp',
        title: 'Lecture 2: Nephron Transport & Alveolar Gas Exchange',
        keyTakeaway: 'GFR regulation balances afferent arteriolar dilation (prostaglandins) and efferent arteriolar constriction (Angiotensin II).',
        bullets: [
          'Proximal Convoluted Tubule (PCT): Reabsorbs ~65% of filtered Na+, water, bicarbonate, and virtually 100% of glucose/amino acids (SGLT2 target).',
          'Thick Ascending Limb of Loop of Henle: Na+/K+/2Cl- cotransporter establishes medullary osmotic gradient (site of Loop diuretics like Furosemide).',
          'Distal Tubule & Collecting Duct: Thiazides inhibit Na+/Cl- cotransport; Aldosterone and Spironolactone act at principal cells.',
          'Ventilation-Perfusion (V/Q) Matching: Alveolar hypoxia triggers local hypoxic pulmonary vasoconstriction to redirect blood toward well-ventilated alveoli.',
        ],
        clinicalPearl: 'NSAIDs block vasodilatory prostaglandins at the afferent arteriole, while ACE inhibitors dilate the efferent arteriole—combined use risks acute kidney injury.',
      },
    ],
    quiz: [
      {
        q: 'During which phase of the cardiac cycle does left ventricular coronary blood flow reach its maximum?',
        opts: ['Diastole', 'Isovolumetric contraction', 'Rapid ventricular ejection'],
        ans: 0,
        why: 'High intramyocardial pressure compresses coronary vessels during systole, so LV perfusion occurs primarily during diastole.',
      },
      {
        q: 'Which nephron segment contains the Na+/K+/2Cl- cotransporter inhibited by furosemide?',
        opts: ['Thick ascending limb of the loop of Henle', 'Proximal convoluted tubule', 'Bowman capsule'],
        ans: 0,
        why: 'Loop diuretics inhibit the NKCC2 cotransporter in the thick ascending limb, abolishing the medullary concentration gradient.',
      },
      {
        q: 'Why can NSAIDs precipitate acute kidney injury in volume-depleted patients?',
        opts: [
          'They inhibit prostaglandin-mediated dilation of the afferent arteriole, lowering GFR',
          'They permanently destroy aldosterone receptors in the collecting duct',
          'They trigger excessive ADH release from the posterior pituitary',
        ],
        ans: 0,
        why: 'Prostaglandins maintain afferent arteriolar dilation during hypoperfusion; blocking COX reduces renal plasma flow and GFR.',
      },
    ],
  },
  {
    id: 'Microbiology',
    subtitle: 'Bacteriology, Mycobacteria, Parasitology, Virology & Antimicrobial Resistance',
    targetMinutes: 50,
    lectureNotes: [
      {
        id: 'micro-bacteria',
        title: 'Lecture 1: Bacterial Cell Wall Architecture & Acid-Fast Pathogens',
        keyTakeaway: 'Gram-positive bacteria carry a thick peptidoglycan layer; Gram-negative bacteria possess an outer LPS membrane and periplasmic space.',
        bullets: [
          'β-Lactam Antibiotics (Penicillins, Cephalosporins, Carbapenems): Bind Penicillin-Binding Proteins (PBPs) to block peptidoglycan cross-linking.',
          'Mycobacterium tuberculosis: Acid-fast bacillus with mycolic acid cell wall; visualized via Ziehl-Neelsen AFB smear and rapidly detected by GeneXpert MTB/RIF.',
          'Salmonella Typhi: Gram-negative rod causing enteric fever with step-ladder fever, relative bradycardia (Faget sign), and rose spots.',
          'Resistance Mechanisms: β-lactamase production, altered PBPs (MRSA mecA), ribosomal methylation, and efflux pumps.',
        ],
        clinicalPearl: 'Always collect two sets of blood cultures BEFORE initiating empiric IV broad-spectrum antibiotics in suspected sepsis (within the 1-hour bundle).',
      },
      {
        id: 'micro-parasites-viruses',
        title: 'Lecture 2: Malaria (Plasmodium spp.), Dengue & Enteric Viruses',
        keyTakeaway: 'Plasmodium falciparum causes severe microvascular sequestration and cerebral malaria; P. vivax/ovale form dormant hepatic hypnozoites.',
        bullets: [
          'Malaria Diagnosis: Rapid Diagnostic Test (Pf/Pan) and thick/thin blood smears; IV Artesunate is first-line for severe malaria.',
          'Radical Cure: Primaquine eliminates P. vivax/ovale liver hypnozoites—check G6PD status before prescribing to prevent hemolysis.',
          'Dengue Virus: Flavivirus transmitted by Aedes aegypti; causes high fever, retro-orbital pain, thrombocytopenia, and plasma leakage—treat fever with Paracetamol, avoid NSAIDs.',
          'Acute Gastroenteritis: Rotavirus and Norovirus are leading viral causes; ORS + Zinc prevent dehydration mortality.',
        ],
        clinicalPearl: 'In enteric fever, blood cultures have highest yield in week 1, whereas stool and urine cultures become increasingly positive in weeks 2–3.',
      },
    ],
    quiz: [
      {
        q: 'Which laboratory screening is mandatory before giving Primaquine for radical cure of P. vivax or P. ovale?',
        opts: ['G6PD enzyme status', 'Serum uric acid', 'Anti-dsDNA antibody'],
        ans: 0,
        why: 'Primaquine can trigger severe oxidative hemolytic anemia in patients with G6PD deficiency.',
      },
      {
        q: 'Which diagnostic test rapidly detects Mycobacterium tuberculosis AND rifampicin resistance directly from sputum?',
        opts: ['GeneXpert MTB/RIF', 'Widal agglutination test', 'Mantoux skin test alone'],
        ans: 0,
        why: 'GeneXpert MTB/RIF is a molecular NAAT that detects M. tuberculosis DNA and rpoB mutations conferring rifampicin resistance.',
      },
      {
        q: 'Why should NSAIDs and aspirin be avoided when treating fever in suspected Dengue infection?',
        opts: [
          'They increase bleeding and platelet-dysfunction risk',
          'They convert dengue into bacterial meningitis',
          'They block oral rehydration salt absorption',
        ],
        ans: 0,
        why: 'Dengue causes thrombocytopenia and capillary fragility; Paracetamol is preferred while NSAIDs/aspirin increase hemorrhagic risk.',
      },
    ],
  },
  {
    id: 'Biochemistry',
    subtitle: 'Cellular Bioenergetics, Enzyme Kinetics, Acid-Base Balance & Clinical Liver/Renal Panels',
    targetMinutes: 45,
    lectureNotes: [
      {
        id: 'biochem-metabolism',
        title: 'Lecture 1: Glycolysis, TCA Cycle & Glutathione Detoxification',
        keyTakeaway: 'ATP yield relies on NAD+/FAD electron shuttles; glutathione (GSH) protects hepatocytes from reactive drug metabolites.',
        bullets: [
          'Rate-Limiting Enzymes: Phosphofructokinase-1 (PFK-1) in glycolysis; Isocitrate dehydrogenase in TCA; HMG-CoA reductase in cholesterol synthesis (statin target).',
          'Metformin Mechanism: Activates AMPK and inhibits hepatic mitochondrial complex I / gluconeogenesis, lowering fasting blood glucose without hypoglycemia.',
          'Acetaminophen Toxicity: High doses saturate glucuronidation/sulfation, shifting metabolism via CYP2E1 to toxic NAPQI, which depletes hepatic glutathione.',
          'N-acetylcysteine (NAC) restores cysteine/glutathione stores to detoxify NAPQI before centrilobular hepatic necrosis occurs.',
        ],
        clinicalPearl: 'In lactic acidosis or severe sepsis, impaired tissue oxygen delivery shifts pyruvate to lactate via lactate dehydrogenase—serum lactate >4 mmol/L demands urgent resuscitation.',
      },
      {
        id: 'biochem-kinetics-acidbase',
        title: 'Lecture 2: Enzyme Kinetics & Henderson-Hasselbalch Acid-Base Balance',
        keyTakeaway: 'Competitive inhibitors increase apparent Km without changing Vmax; non-competitive inhibitors lower Vmax without changing Km.',
        bullets: [
          'Michaelis-Menten Kinetics: Km reflects substrate affinity (lower Km = higher affinity); Vmax reflects maximal enzyme velocity.',
          'Arterial Blood Gas (ABG) Reference: pH 7.35–7.45, PaCO2 35–45 mmHg, HCO3- 22–26 mEq/L.',
          'Anion Gap = Na+ - (Cl- + HCO3-); elevated anion gap metabolic acidosis (MUDPILES) includes lactic acidosis, DKA, and uremia.',
          'Electrolytes & Arrhythmias: Hypokalemia (↓ K+) potentiates Digoxin binding to Na+/K+-ATPase and precipitates life-threatening digoxin toxicity.',
        ],
        clinicalPearl: 'Always check serum potassium and renal function before administering Digoxin or potassium-sparing/loop diuretics.',
      },
    ],
    quiz: [
      {
        q: 'How does N-acetylcysteine (NAC) prevent liver necrosis after acetaminophen overdose?',
        opts: [
          'It replenishes hepatic glutathione stores to detoxify the toxic NAPQI metabolite',
          'It directly chelates acetaminophen in the renal glomerulus',
          'It blocks PFK-1 in glycolysis to slow liver ATP consumption',
        ],
        ans: 0,
        why: 'NAC serves as a cysteine precursor that restores glutathione (GSH), neutralizing NAPQI into non-toxic mercapturic acid.',
      },
      {
        q: 'In enzyme kinetics, how does a pure competitive inhibitor alter Km and Vmax?',
        opts: [
          'Increases apparent Km while Vmax remains unchanged',
          'Decreases both Km and Vmax proportionally',
          'Decreases Km and increases Vmax',
        ],
        ans: 0,
        why: 'Because high substrate concentration can outcompete a competitive inhibitor, Vmax is unchanged while more substrate (higher Km) is needed to reach half-Vmax.',
      },
      {
        q: 'Which electrolyte disturbance strongly increases the risk of Digoxin toxicity?',
        opts: ['Hypokalemia (low K+)', 'Hypernatremia', 'Mild hypercalcemia alone without cardiac changes'],
        ans: 0,
        why: 'Potassium and Digoxin compete at the Na+/K+-ATPase binding site; low K+ allows greater digoxin binding and toxicity.',
      },
    ],
  },
];

export const healthBooks: HealthBook[] = [];

export const defaultFlashcards: Omit<FlashcardItem, 'userId'>[] = [
  {
    id: 'fc-1',
    subject: 'Pharmacology',
    front: 'What is the specific antidote for Heparin overdose, and which lab test monitors it?',
    back: 'Antidote: Protamine sulfate. Lab monitoring: aPTT (activated partial thromboplastin time).',
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    nextReviewAt: new Date().toISOString(),
  },
  {
    id: 'fc-2',
    subject: 'Pharmacology',
    front: 'Why must Nitrates (Nitroglycerin) NEVER be combined with PDE-5 inhibitors (Sildenafil)?',
    back: 'Both elevate cGMP via nitric oxide signaling, causing synergistic vasodilation and severe, potentially fatal hypotension.',
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    nextReviewAt: new Date().toISOString(),
  },
  {
    id: 'fc-3',
    subject: 'Pharmacology',
    front: 'What are the 4 organ systems monitored regularly during Amiodarone therapy?',
    back: 'Lungs (pulmonary fibrosis), Liver (hepatotoxicity/LFTs), Thyroid (hypo/hyperthyroidism), and ECG (QT prolongation/bradycardia).',
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    nextReviewAt: new Date().toISOString(),
  },
  {
    id: 'fc-4',
    subject: 'Anatomy & Physiology',
    front: 'Where is McBurney’s point located anatomically?',
    back: 'One-third of the distance along a straight line from the right anterior superior iliac spine (ASIS) to the umbilicus.',
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    nextReviewAt: new Date().toISOString(),
  },
  {
    id: 'fc-5',
    subject: 'Anatomy & Physiology',
    front: 'What are the three components of the qSOFA bedside sepsis score?',
    back: '1) Respiratory rate ≥ 22/min, 2) Systolic BP ≤ 100 mmHg, 3) Altered mentation (GCS < 15). Score ≥ 2 indicates high risk.',
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    nextReviewAt: new Date().toISOString(),
  },
  {
    id: 'fc-6',
    subject: 'Microbiology',
    front: 'What is the standard adult first-line regimen and duration for drug-susceptible Pulmonary TB?',
    back: '2HRZE / 4HR: 2 months intensive (Isoniazid, Rifampicin, Pyrazinamide, Ethambutol) + 4 months continuation (Isoniazid, Rifampicin).',
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    nextReviewAt: new Date().toISOString(),
  },
  {
    id: 'fc-7',
    subject: 'Microbiology',
    front: 'What test is required before giving Primaquine for P. vivax/ovale radical cure, and why?',
    back: 'G6PD activity test—Primaquine triggers acute oxidative hemolytic anemia in G6PD-deficient individuals.',
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    nextReviewAt: new Date().toISOString(),
  },
  {
    id: 'fc-8',
    subject: 'Biochemistry',
    front: 'Which toxic metabolite causes Acetaminophen hepatotoxicity, and how does NAC rescue the liver?',
    back: 'NAPQI (generated by CYP2E1) depletes glutathione; N-acetylcysteine (NAC) replenishes glutathione (GSH) to neutralize NAPQI.',
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    nextReviewAt: new Date().toISOString(),
  },
];

export const seedStudyGroups: StudyGroup[] = [
  {
    id: 'grp-pharm-rounds',
    name: 'Clinical Pharmacology Rounds',
    subject: 'Pharmacology',
    description: 'High-yield drug classes, antidotes, and #1–#209 formulary flashcard sprints.',
    createdByUid: 'system-faculty',
    createdByName: 'Dr. A. Farah (Faculty)',
    memberCount: 28,
  },
  {
    id: 'grp-micro-opd',
    name: 'Infectious Disease & OPD Cases',
    subject: 'Microbiology',
    description: 'Discuss Sepsis 1-Hour Bundle, Malaria ACT dosing, TB 2HRZE/4HR, and #01–#100 OPD clues.',
    createdByUid: 'system-faculty',
    createdByName: 'Hilaac Study Leads',
    memberCount: 34,
  },
  {
    id: 'grp-anatomy-biochem',
    name: 'Pre-Clinical Foundations (A&P + Biochem)',
    subject: 'Anatomy & Physiology',
    description: 'Organ hemodynamics, nephron transport, enzyme kinetics, and acid-base practice.',
    createdByUid: 'system-faculty',
    createdByName: 'Amina Warsame',
    memberCount: 19,
  },
];

export const seedLeaderboard: LeaderboardEntry[] = [
  { uid: 'peer-1', displayName: 'Amina Warsame', role: 'student', xp: 1420, studyMinutes: 340, streakDays: 12 },
  { uid: 'peer-2', displayName: 'Yusuf Abdi', role: 'student', xp: 1280, studyMinutes: 295, streakDays: 9 },
  { uid: 'peer-3', displayName: 'Dr. Halima Noor', role: 'teacher', xp: 1150, studyMinutes: 260, streakDays: 14 },
  { uid: 'peer-4', displayName: 'Khadija Omar', role: 'student', xp: 940, studyMinutes: 210, streakDays: 6 },
];
