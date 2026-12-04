import type { CareTip } from './careTips';

export const DISEASE_GUIDE = 'Disease Guide';
export type DiseaseGuide = Omit<CareTip, 'category' | 'listTitle' | 'source'> & {
  affected: string;
  classification: string;
  spread: string[];
  signs: string[];
  exposure?: string;
  sources: { title: string; url: string }[];
  disclaimer: string;
};

// Educational draft supplied for PetLaya. Clinical review is pending.
export const diseaseGuides: DiseaseGuide[] = [
  {
    "id": "canine-parvo",
    "title": "Canine Parvovirus (Parvo)",
    "icon": "shield",
    "affected": "Dogs",
    "classification": "Viral infection · Highly contagious",
    "preview": "A potentially life-threatening infection that primarily affects puppies and unvaccinated dogs. Vaccination and proper hygiene help reduce the risk of infection.",
    "why": "Canine parvovirus is a serious viral disease that damages a dog's intestinal lining and weakens its immune system. Puppies and unvaccinated dogs are especially vulnerable.",
    "spread": [
      "Contact with infected dog feces.",
      "Exposure to contaminated environments.",
      "Contact with contaminated shoes, bowls, toys, and other objects."
    ],
    "signs": [
      "Vomiting",
      "Severe or bloody diarrhea",
      "Loss of appetite",
      "Extreme tiredness or weakness",
      "Fever",
      "Dehydration"
    ],
    "guidance": [
      "Follow your veterinarian's recommended vaccination schedule.",
      "Avoid high-risk areas until your puppy has adequate vaccination protection.",
      "Keep sick dogs separated from healthy dogs.",
      "Clean pet belongings and contaminated areas using disinfectants recommended by your veterinarian.",
      "Avoid contact with infected or potentially infected dogs."
    ],
    "when": "Contact your veterinarian immediately if your dog develops vomiting, diarrhea, or unusual weakness, especially if your dog is young or unvaccinated. Early veterinary treatment improves the chances of recovery. Call the clinic before arriving to reduce exposure to other pets.",
    "sources": [
      {
        "title": "Cornell University College of Veterinary Medicine — Parvovirus: Transmission to Treatment",
        "url": "https://www.vet.cornell.edu/departments-centers-and-institutes/riney-canine-health-center/canine-health-topics/parvovirus-transmission-treatment"
      }
    ],
    "disclaimer": "Educational information only. This does not replace professional veterinary diagnosis or treatment."
  },
  {
    "id": "leptospirosis",
    "title": "Leptospirosis (Lepto)",
    "icon": "water",
    "affected": "Primarily dogs",
    "classification": "Bacterial infection · Zoonotic",
    "preview": "A bacterial disease that can damage the kidneys and liver. It spreads through infected urine and contaminated water or soil and can also affect humans.",
    "why": "Leptospirosis is an infectious disease caused by Leptospira bacteria. It can result in severe organ damage if not treated promptly.",
    "spread": [
      "Exposure to urine from infected animals.",
      "Drinking or contacting contaminated water.",
      "Contact with contaminated soil.",
      "Exposure to infected rodents.",
      "Contact with contaminated floodwater."
    ],
    "signs": [
      "Fever",
      "Vomiting",
      "Loss of appetite",
      "Weakness or tiredness",
      "Changes in drinking and urination",
      "Yellowing of the eyes or gums",
      "Dehydration"
    ],
    "guidance": [
      "Ask your veterinarian about leptospirosis vaccination.",
      "Keep your pet away from floodwater and potentially contaminated puddles.",
      "Provide safe and clean drinking water.",
      "Control rodents around your home.",
      "Maintain a clean living environment.",
      "Avoid direct contact with the urine of potentially infected animals."
    ],
    "when": "Seek veterinary care immediately if your dog develops signs of illness after possible exposure to contaminated water, urine, or rodents. Avoid direct contact with the urine of an infected pet and follow your veterinarian's hygiene instructions.",
    "sources": [
      {
        "title": "Centers for Disease Control and Prevention (CDC) — Leptospirosis in Animals",
        "url": "https://www.cdc.gov/leptospirosis/pets/index.html"
      }
    ],
    "disclaimer": "Educational information only. This does not replace professional veterinary diagnosis or treatment."
  },
  {
    "id": "giardiasis",
    "title": "Giardiasis",
    "icon": "illness",
    "affected": "Dogs and cats",
    "classification": "Parasitic infection · Contagious",
    "preview": "An intestinal infection that may cause diarrhea and digestive problems. Clean drinking water, proper sanitation, and regular hygiene help reduce transmission.",
    "why": "Giardiasis is caused by a microscopic parasite called Giardia that affects the digestive system. Puppies and kittens may be more vulnerable to illness. Some infected pets may appear healthy while still spreading the parasite.",
    "spread": [
      "Drinking contaminated water.",
      "Swallowing material contaminated with infected feces.",
      "Licking contaminated fur or surfaces.",
      "Exposure to contaminated soil, bowls, or litter boxes."
    ],
    "signs": [
      "Persistent or recurring diarrhea",
      "Soft or loose stools",
      "Digestive discomfort",
      "Vomiting",
      "Dehydration"
    ],
    "guidance": [
      "Provide fresh and clean drinking water.",
      "Prevent pets from drinking from potentially contaminated ponds or puddles.",
      "Remove pet waste promptly.",
      "Clean food bowls, water bowls, toys, and bedding regularly.",
      "Clean litter boxes daily.",
      "Wash your hands after handling pet waste."
    ],
    "when": "Contact your veterinarian if your pet experiences persistent diarrhea or shows signs of dehydration. Veterinary testing may be needed to identify the cause and determine appropriate treatment.",
    "sources": [
      {
        "title": "Centers for Disease Control and Prevention (CDC) — About Giardia and Pets",
        "url": "https://www.cdc.gov/giardia/about/about-giardia-and-pets.html"
      }
    ],
    "disclaimer": "Educational information only. This does not replace professional veterinary diagnosis or treatment."
  },
  {
    "id": "rabies",
    "title": "Rabies",
    "icon": "paw",
    "affected": "Dogs and cats",
    "classification": "Viral infection · Zoonotic · Fatal once symptoms develop",
    "preview": "A deadly viral disease that affects the nervous system and can spread to humans. Regular vaccination and responsible pet ownership are essential for prevention.",
    "why": "Rabies is a viral infection that damages the brain and nervous system. It is almost always fatal once clinical signs develop, but it is preventable through vaccination and appropriate exposure management.",
    "spread": [
      "Bites from infected animals.",
      "Scratches contaminated with infected saliva.",
      "Infected saliva entering open wounds, the eyes, nose, or mouth."
    ],
    "signs": [
      "Sudden behavioral changes",
      "Unusual aggression or abnormal friendliness",
      "Excessive salivation",
      "Difficulty swallowing",
      "Loss of coordination",
      "Paralysis",
      "Seizures"
    ],
    "guidance": [
      "Keep rabies vaccinations up to date.",
      "Avoid contact with stray or potentially infected animals.",
      "Supervise pets when outdoors.",
      "Prevent pets from roaming freely.",
      "Report suspected rabies exposure to your veterinarian and appropriate local authorities."
    ],
    "when": "Immediately contact a veterinarian or local authorities if your pet is bitten by a potentially infected animal or shows suspicious behavioral or neurological changes. Do not handle a suspected rabid animal without professional guidance.",
    "exposure": "Wash the affected area immediately with soap and running water for at least 15 minutes. Proceed promptly to the nearest Animal Bite Treatment Center (ABTC) for assessment and appropriate treatment. Do not wait for symptoms to appear.",
    "sources": [
      {
        "title": "American Veterinary Medical Association (AVMA) — Preventing Rabies",
        "url": "https://ebusiness.avma.org/Files/ProductDownloads/mcm-client-brochures-rabies-2023.pdf"
      },
      {
        "title": "Philippine Department of Health, Bicol — Animal Bites, Scratches and Rabies Prevention",
        "url": "https://bicol.doh.gov.ph/news-releases/doh-bicol-chd-urges-immediate-treatment-after-animal-bites-scratches-responsible-pet-ownership-key-to-rabies-prevention/"
      }
    ],
    "disclaimer": "Educational information only. Suspected rabies exposure requires immediate professional attention."
  },
  {
    "id": "kennel-cough",
    "title": "Kennel Cough",
    "icon": "illness",
    "affected": "Dogs",
    "classification": "Respiratory infection · Highly contagious",
    "preview": "A contagious respiratory illness commonly spread in places where dogs gather. Vaccination and reduced exposure to sick dogs can help lower the risk of severe illness.",
    "why": "Kennel cough is commonly used to describe canine infectious respiratory disease complex (CIRDC), an illness caused by different viruses and bacteria. Some cases may develop into more serious conditions, such as pneumonia.",
    "spread": [
      "Respiratory droplets from coughing or sneezing dogs.",
      "Direct contact with infected dogs.",
      "Shared contaminated bowls, toys, and equipment.",
      "Exposure in grooming facilities, boarding facilities, shelters, and other places where dogs gather."
    ],
    "signs": [
      "Persistent dry or honking cough",
      "Sneezing",
      "Nasal discharge",
      "Reduced appetite",
      "Tiredness",
      "Fever in more serious cases"
    ],
    "guidance": [
      "Discuss appropriate respiratory disease vaccines with your veterinarian.",
      "Avoid close contact with dogs showing respiratory symptoms.",
      "Clean shared pet belongings regularly.",
      "Keep sick dogs away from other dogs.",
      "Follow veterinary advice before returning a recovering dog to group activities."
    ],
    "when": "Contact your veterinarian if your dog develops persistent coughing, reduced appetite, or unusual tiredness. Difficulty breathing requires immediate veterinary attention.",
    "sources": [
      {
        "title": "American Veterinary Medical Association — Canine Infectious Respiratory Disease Complex",
        "url": "https://avma.org/resources-tools/pet-owners/petcare/canine-infectious-respiratory-disease-complex-kennel-cough"
      },
      {
        "title": "Cornell University College of Veterinary Medicine — The Risks of Kennel Cough",
        "url": "https://www.vet.cornell.edu/departments-centers-and-institutes/riney-canine-health-center/health-info/risks-kennel-cough"
      }
    ],
    "disclaimer": "Educational information only. This does not replace professional veterinary diagnosis or treatment."
  },
  {
    "id": "canine-distemper",
    "title": "Canine Distemper",
    "icon": "shield",
    "affected": "Dogs",
    "classification": "Viral infection · Highly contagious",
    "preview": "A serious viral disease that can affect the respiratory, digestive, and nervous systems. Following recommended vaccination schedules is essential for protection.",
    "why": "Canine distemper is a potentially fatal viral infection that affects multiple body systems and weakens the immune system. Puppies and unvaccinated dogs are particularly at risk.",
    "spread": [
      "Respiratory droplets from infected animals.",
      "Direct contact with infected dogs.",
      "Contact with infected bodily fluids.",
      "Exposure to certain infected wild animals."
    ],
    "signs": [
      "Fever",
      "Eye or nasal discharge",
      "Coughing",
      "Vomiting and diarrhea",
      "Loss of appetite",
      "Muscle twitching",
      "Difficulty walking",
      "Seizures"
    ],
    "guidance": [
      "Complete your dog's recommended vaccination schedule.",
      "Keep booster vaccinations up to date.",
      "Avoid contact with infected animals.",
      "Separate sick dogs from healthy pets.",
      "Follow veterinary guidance regarding isolation and recovery."
    ],
    "when": "Seek veterinary attention immediately if your dog develops symptoms associated with distemper, particularly muscle twitching, seizures, or breathing difficulties. Early veterinary assessment can help manage complications and reduce transmission.",
    "sources": [
      {
        "title": "Cornell University College of Veterinary Medicine — Canine Distemper Virus",
        "url": "https://www.vet.cornell.edu/departments-centers-and-institutes/riney-canine-health-center/canine-health-information/canine-distemper-virus"
      }
    ],
    "disclaimer": "Educational information only. This does not replace professional veterinary diagnosis or treatment."
  },
  {
    "id": "feline-panleukopenia",
    "title": "Feline Panleukopenia (Feline Parvo)",
    "icon": "paw",
    "affected": "Cats",
    "classification": "Viral infection · Highly contagious",
    "preview": "A severe viral infection that affects cats, particularly kittens and unvaccinated cats. Vaccination and appropriate disinfection are important preventive measures.",
    "why": "Feline panleukopenia is a serious disease caused by feline parvovirus. It damages rapidly dividing cells, including cells involved in immunity and intestinal health, and can lead to life-threatening complications.",
    "spread": [
      "Contact with infected cats or their bodily waste.",
      "Exposure to contaminated environments.",
      "Contact with contaminated bedding, bowls, litter boxes, or equipment.",
      "Transfer of the virus through contaminated clothing or footwear."
    ],
    "signs": [
      "Fever",
      "Vomiting",
      "Diarrhea (not present in every case)",
      "Loss of appetite",
      "Severe tiredness",
      "Dehydration",
      "Abdominal discomfort"
    ],
    "guidance": [
      "Follow your veterinarian's recommended feline vaccination schedule.",
      "Keep vaccination boosters up to date.",
      "Limit exposure to potentially infected cats.",
      "Separate infected cats from healthy cats.",
      "Use veterinarian-recommended disinfectants to clean contaminated areas and equipment.",
      "Consult your veterinarian before introducing potentially exposed cats into your household."
    ],
    "when": "Contact your veterinarian immediately if your cat develops vomiting, diarrhea, severe weakness, or loss of appetite, especially if your cat is young or unvaccinated. Inform the clinic before arriving so appropriate infection-control measures can be prepared.",
    "sources": [
      {
        "title": "Cornell University College of Veterinary Medicine — Feline Panleukopenia Virus",
        "url": "https://www.vet.cornell.edu/departments-centers-and-institutes/cornell-feline-health-center/health-information/feline-health-topics/feline-panleukopenia-virus"
      }
    ],
    "disclaimer": "Educational information only. This does not replace professional veterinary diagnosis or treatment."
  }
];

const advisoryNames: Record<string, string> = {
  'canine parvoviral enteritis': 'canine-parvo',
  'canine parvovirus': 'canine-parvo',
  'canine parvo': 'canine-parvo',
  'parvovirus': 'canine-parvo',
  'parvo': 'canine-parvo',
  'leptospirosis': 'leptospirosis',
  'lepto': 'leptospirosis',
  'giardiasis': 'giardiasis',
  'giardia': 'giardiasis',
  'rabies': 'rabies',
  'kennel cough': 'kennel-cough',
  'kennel cough / cirdc': 'kennel-cough',
  'cirdc': 'kennel-cough',
  'canine infectious respiratory disease complex': 'kennel-cough',
  'bordetella': 'kennel-cough',
  'canine distemper': 'canine-distemper',
  'distemper': 'canine-distemper',
  'canine distemper virus': 'canine-distemper',
  'feline panleukopenia': 'feline-panleukopenia',
  'feline panleukopenia virus': 'feline-panleukopenia',
  'feline parvo': 'feline-panleukopenia',
  'feline parvovirus': 'feline-panleukopenia',
  'feline distemper': 'feline-panleukopenia',
};

export function guideForAdvisory(title: string) {
  const name = title.replace(/^[^:]+:\s*/, '').replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase();
  return Object.hasOwn(advisoryNames, name) ? advisoryNames[name] : undefined;
}
