// The FTS postings for the words on each axis form its inverted index. Project
// only the bounded candidate page, so there is no second copy of private text
// to invalidate on reset, rollback or deletion.
const synonyms = [
  "late delayed delay overdue postponed",
  "parcel package shipment delivery",
  "automobile car vehicle auto",
  "repair maintenance servicing fix",
  "vacation holiday getaway",
  "expense spending expenditure cost price",
  "doctor physician clinician",
  "appointment visit consultation",
  "residence home house",
  "address location whereabouts",
  "purchase buy bought purchasing purchased",
  "ticket pass admission",
  "cancel cancelled canceled canceling cancelling cancellation",
  "reservation booking",
  "workout training exercise",
  "schedule timetable calendar",
  "job employment occupation work",
  "plane airplane aircraft",
  "book novel volume",
  "start begin began started beginning",
  "finish finished complete completed completion end",
  "move moved moving relocate relocated relocation",
  "travel travelled traveled trip journey",
  "flight flying flew fly",
  "rent rental lease",
  "eat ate eating eaten",
  "restaurant cafe diner",
  "favorite favourite preferred prefer",
  "movie film cinema",
  "present gift",
  "meeting meetup gathering",
  "deadline due cutoff",
  "refund reimbursement",
  "payment paid pay",
  "earn earned income salary wage",
  "save saved savings",
  "duration length elapsed",
  "distance far mileage",
  "weight weigh weighed",
  "run running ran",
  "bike bicycle cycling",
  "walk walking walked",
  "learn learned learnt study studied",
  "class course lesson",
  "school college university",
  "child kid children",
  "mom mother mum",
  "dad father",
  "spouse husband wife",
  "dog puppy canine",
  "cat kitten feline",
  "phone mobile cellphone",
  "laptop computer notebook",
  "broken damaged faulty",
  "issue problem trouble",
  "launch release ship deploy deployment",
  "customer client",
  "manager supervisor boss",
  "contact reach contacting",
  "mail email correspondence",
  "photo picture photograph image",
  "recipe cooking cook",
  "recommend recommended suggestion suggested",
  "choose chose chosen pick picked selected",
  "lost lose missing misplaced",
  "found find locate",
  "write wrote written writing",
  "read reading reread",
  "attend attended attending",
  "join joined joining",
  "build built building",
  "send sent sending",
  "sell sold sale",
  "return returned returning",
  "arrive arrived arrival",
  "leave left depart departure",
  "change changed update updated",
];

const topics = [
  "airport flight plane boarding airline terminal",
  "dentist dental tooth teeth cavity orthodontist",
  "library borrow book librarian",
  "garage mechanic car repair",
  "doctor hospital clinic medical appointment",
  "pharmacy prescription medicine medication",
  "hotel accommodation stay lodging room",
  "gym workout fitness training",
  "race marathon running finish",
  "employment interview hiring recruiter resume",
  "salary paycheck income job",
  "school teacher student class education",
  "tuition university degree graduation",
  "trip vacation tourism travel",
  "restaurant dinner lunch meal dining",
  "recipe ingredient kitchen cooking",
  "concert band song music album",
  "author book novel reading",
  "birthday born age birth",
  "wedding anniversary married marriage",
  "pet dog cat vet veterinarian",
  "rent apartment landlord lease",
  "house mortgage property home",
  "bank savings account deposit",
  "bill payment invoice receipt",
  "ticket support problem customer",
  "shipment tracking package delivery",
  "computer keyboard laptop desktop",
  "release version software deployment",
  "deadline schedule date due",
];

function index(groups: readonly string[]) {
  const byWord = new Map<string, Set<string>[]>();
  for (const group of groups) {
    const axis = new Set(group.split(" "));
    for (const word of axis) {
      const entries = byWord.get(word) ?? [];
      entries.push(axis);
      byWord.set(word, entries);
    }
  }
  return byWord;
}

const lexicon = index(synonyms);
const dimensions = index(topics);

function singular(word: string) {
  if (/^[a-z]{3,}ies$/.test(word)) return word.slice(0, -3) + "y";
  if (/^[a-z]{2,}(?:ss|ch|sh|x)es$/.test(word)) return word.slice(0, -2);
  return /^[a-z]{2,}[^siu]s$/.test(word) ? word.slice(0, -1) : word;
}

export function memorySearch(words: readonly string[]) {
  const roots = new Set(words.map(singular));
  const aliases = [...roots].map((root) => [
    root,
    ...(lexicon.get(root) ?? []).flatMap((group) => [...group]),
  ]);
  const axes = new Set([...roots].flatMap((root) => dimensions.get(root) ?? []));
  const vocabulary = [...new Set([...aliases, ...axes].flatMap((group) => [...group]))];
  const shortGroups = [...aliases, ...axes]
    .map((group) => [...new Set(group)].filter((word) => word.length < 5 && !words.includes(word)))
    .filter((group) => group.length > 0);
  const expanded = vocabulary
    .filter((word) => word.length >= 5 && !words.includes(word))
    .slice(0, 32);

  // Tokenize only potential matches. The groups and query words contain
  // letters, digits and underscores only, never regular expression syntax.
  const relevant = [...new Set([...words, ...vocabulary])];
  const pattern = new RegExp(
    "(?<![\\p{L}\\p{N}_])(?:" + relevant.join("|") + ")(?:es|s)?(?![\\p{L}\\p{N}_])",
    "gu",
  );
  const cache = new Map<string, Set<string>>();
  function tokensFor(body: string) {
    const cached = cache.get(body);
    if (cached) return cached;
    if (!words.length) return new Set<string>();
    const tokens = new Set(body.toLowerCase().match(pattern) ?? []);
    cache.set(body, tokens);
    return tokens;
  }

  function similarity(tokens: ReadonlySet<string>) {
    if (!tokens.size) return 0;
    const forms = new Set<string>();
    const vector = new Set<Set<string>>();
    for (const token of tokens) {
      const root = singular(token);
      forms.add(root);
      for (const axis of dimensions.get(root) ?? []) vector.add(axis);
    }
    let related = 0;
    for (const group of aliases) {
      if (group.some((word) => tokens.has(word) && words.includes(word))) continue;
      if (group.some((word) => forms.has(word))) related++;
    }
    let overlap = 0;
    for (const axis of axes) if (vector.has(axis)) overlap++;
    const cosine = overlap / Math.sqrt(Math.max(1, axes.size * vector.size));
    return 3 * related + 2 * cosine;
  }
  return { expanded, shortGroups, similarity, tokensFor };
}
