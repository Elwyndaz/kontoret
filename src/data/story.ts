export type SpeakerId = "liv" | "nadja" | "goran" | "mira";
export type Axis = "tydlighet" | "trygghet" | "delaktighet";
export type Scores = Record<Axis, number>;

export interface StoryState {
  scores: Scores;
  tags: Set<string>;
}

// The pixel bubble a colleague shows for the rest of the day. It illustrates the reply, never a verdict (STORY.md).
export type ReactionId = "doc" | "bulb" | "calendar" | "hourglass" | "question" | "heart" | "speech" | "headphones" | "envelope" | "dots" | "check" | "zzz";

// One mail in the office's thread about the new boss. It comments on what happened and never judges the player.
export interface Mail {
  from: SpeakerId;
  text: string;
}

export interface Choice {
  prompt: string;
  response: string;
  effects: Partial<Scores>;
  tag: string;
  reaction: ReactionId;
  // Written by someone who was not in the talk, and only about this answer, so every path holds together.
  mail: Mail;
}

export interface Dilemma {
  id: string;
  speaker: SpeakerId;
  speakerName: string;
  stamp: string;
  opener: string;
  // First matching tag from earlier choices replaces the opener.
  openerIf?: Array<[tag: string, line: string]>;
  choices: [Choice, Choice, Choice];
}

export const speakers: Record<SpeakerId, string> = { liv: "LIV", nadja: "NADJA", goran: "GÖRAN", mira: "MIRA" };

export const openingMail: Mail = { from: "mira", text: "Nya chefen har stämplat in. Ser ut som någon som fått en överlämning. Säg inget." };

export const dilemmas: Dilemma[] = [
  {
    id: "beställare",
    speaker: "liv",
    speakerName: "LIV",
    stamp: "08:12",
    opener: "Välkommen. Projekt Samsyn har tre beställare, och samtliga tror att de är den diskreta. Jag försöker fastställa vilken fil som är verkligheten.",
    choices: [
      {
        prompt: "Vem borde äga det här? Jag pratar med alla tre i dag.",
        response: "Ingen har frågat det på åtta månader. Jag skickar dig SLUTLIG_8_ny_NY2 så du har något att peka på.",
        effects: { tydlighet: 1 },
        tag: "owner",
        reaction: "doc",
        mail: { from: "nadja", text: "Chefen ska prata med alla tre beställarna. Samma dag! Jag har bokat fika åt den som blir kvar." },
      },
      {
        prompt: "Vad skulle du göra om det var ditt beslut?",
        response: "Jag skulle välja en. Vilken som helst. Men jag är inte chef, och det har alla tre påpekat.",
        effects: { trygghet: 1, delaktighet: 1 },
        tag: "ask",
        reaction: "bulb",
        mail: { from: "goran", text: "Chefen frågade Liv vad hon skulle göra. Jag har jobbat här i elva år och aldrig sett det." },
      },
      {
        prompt: "Ska vi boka ett möte och reda ut det?",
        response: "Jag vill att du tänker igenom vad du just gjorde.",
        effects: { tydlighet: -1, delaktighet: 1 },
        tag: "meeting",
        reaction: "calendar",
        mail: { from: "goran", text: "Det blir ett möte om Samsyn. Jag för statistik." },
      },
    ],
  },
  {
    id: "nyhetsbrev",
    speaker: "nadja",
    speakerName: "NADJA",
    stamp: "09:40",
    opener: "Hej hej! Jag har ett nyhetsbrev klart om Samsyn: 'Nystart 2.0, nu med gemensam riktning'. Går ut till hela organisationen klockan tolv. Vill du säga något?",
    openerIf: [
      ["meeting", "Hörde att du bokat ett möte om Samsyn. Jag har redan gjort en agenda. Med tema. Och ett nyhetsbrev: 'Nystart 2.0'. Går ut klockan tolv, okej?"],
    ],
    choices: [
      {
        prompt: "Vänta med utskicket tills vi vet vem som äger projektet.",
        response: "Vänta? Vi har inte väntat sedan 2023. Men okej. Jag sparar det som utkast. Bredvid de andra sex.",
        effects: { tydlighet: 1, delaktighet: -1 },
        tag: "hold",
        reaction: "hourglass",
        mail: { from: "liv", text: "Nyhetsbrevet är stoppat. Det är det tydligaste vi har skickat ut i år." },
      },
      {
        prompt: "Skicka, men skriv vad som faktiskt är oklart just nu.",
        response: "Skriva att det är oklart. I ett nyhetsbrev. Jag kollar om mallen tillåter det.",
        effects: { trygghet: 1, delaktighet: 1 },
        tag: "honest",
        reaction: "question",
        mail: { from: "mira", text: "Nyhetsbrevet ska säga att något är oklart. Två personer har redan frågat om vi är hackade." },
      },
      {
        prompt: "Kör. Det är bra att visa fart första dagen.",
        response: "Älskar det. Jag lägger till ett citat från dig. Jag hittar på något, du kan godkänna i efterhand.",
        effects: { tydlighet: -1 },
        tag: "spin",
        reaction: "heart",
        mail: { from: "liv", text: "Nystart 2.0 går ut klockan tolv. Jag har kvar muggen från 1.0." },
      },
    ],
  },
  {
    id: "grunden",
    speaker: "goran",
    speakerName: "GÖRAN",
    stamp: "11:05",
    opener: "Jag ska säga det en gång, lågt. Samsyn står på en teknisk grund som inte håller. Jag sa det för åtta månader sedan. Jag fick ett utvecklingssamtal.",
    openerIf: [
      ["spin", "Jag såg nyhetsbrevet. 'Nystart'. Det är fjärde. Jag ska säga en sak lågt: Samsyn står på en teknisk grund som inte håller. Jag sa det för åtta månader sedan. Jag fick ett utvecklingssamtal."],
    ],
    choices: [
      {
        prompt: "Berätta mer. Jag vill höra det före mötet, inte efter.",
        response: "Före mötet. Det är nytt. Ge mig tjugo minuter och en whiteboard som ingen fotograferar.",
        effects: { trygghet: 1, delaktighet: 1 },
        tag: "listen",
        reaction: "speech",
        mail: { from: "mira", text: "Göran har bett om en whiteboard. Göran. Någon borde skriva ner datumet." },
      },
      {
        prompt: "Skriv ner det i ett PM så tar jag det uppåt.",
        response: "Jag har ett PM. Det heter PM_grund_v3. Ingen har öppnat det. Men visst, jag skickar det igen.",
        effects: { tydlighet: 1, trygghet: -1 },
        tag: "pm",
        reaction: "doc",
        mail: { from: "liv", text: "PM_grund_v3 är på väg uppåt igen. Det hittar själv vid det här laget." },
      },
      {
        prompt: "Vi kör på beslutet. Det är inte läge att riva upp nu.",
        response: "Förstår. Jag sätter på hörlurarna igen.",
        effects: { tydlighet: 1, trygghet: -1, delaktighet: -1 },
        tag: "push",
        reaction: "headphones",
        mail: { from: "nadja", text: "Göran har hörlurarna på. Jag tolkar det som ett ja!" },
      },
    ],
  },
  {
    id: "ryktet",
    speaker: "mira",
    speakerName: "MIRA",
    stamp: "13:20",
    opener: "Det går ett rykte om att den nya chefen ska slå ihop våra två team. Ryktet kom före dig. Vi har haft mejltråd om det sedan i tisdags. Om dig.",
    openerIf: [
      ["push", "Göran satte på hörlurarna igen. Det brukar betyda något. Och det går ett rykte om att du ska slå ihop våra två team. Mejltråden om det är äldre än din anställning."],
    ],
    choices: [
      {
        prompt: "Jag vet inte mer än ni. När jag vet säger jag det, även om det är obekvämt.",
        response: "Det är första gången någon sagt 'jag vet inte' på det här kontoret utan att blinka. Jag vidarebefordrar. Ordagrant.",
        effects: { trygghet: 1, tydlighet: 1 },
        tag: "open",
        reaction: "envelope",
        mail: { from: "goran", text: "Chefen sa 'jag vet inte'. Jag läste det två gånger. Det stod kvar." },
      },
      {
        prompt: "Det är inget beslutat. Ni behöver inte oroa er.",
        response: "'Inget beslutat' är exakt vad förra chefen sa. Tre veckor före omorganisationen. Jag lägger till det i tråden.",
        effects: { trygghet: -1 },
        tag: "soothe",
        reaction: "dots",
        mail: { from: "liv", text: "'Inget beslutat.' Jag har börjat packa skrivbordslådan. Bara den översta." },
      },
      {
        prompt: "Vad skulle behöva vara sant för att det skulle kännas okej?",
        response: "Att någon frågade oss innan. Så det där du gör nu. Fortsätt, så försöker jag att inte bli misstänksam.",
        effects: { delaktighet: 1, trygghet: 1, tydlighet: -1 },
        tag: "explore",
        reaction: "bulb",
        mail: { from: "nadja", text: "Chefen frågade vad som skulle kännas okej! Kan vi göra en workshop av det?" },
      },
    ],
  },
  {
    id: "beslutet",
    speaker: "liv",
    speakerName: "LIV",
    stamp: "15:50",
    opener: "Alla tre beställare har hört av sig. Alla tre vill träffa dig enskilt. Ingen vill träffa varandra. Vad gör vi med Samsyn?",
    openerIf: [
      ["owner", "Du pratade med alla tre. Alla tre tackade för förtroendet. Ingen av dem menade samma sak. Vad gör vi med Samsyn?"],
      ["meeting", "Mötet är bokat. Alla tre beställare har tackat nej, med olika anledningar. Vad gör vi med Samsyn?"],
    ],
    choices: [
      {
        prompt: "Jag utser en beställare i dag och tar smällen.",
        response: "En beställare. Jag har väntat på den meningen sedan mars. Jag byter filnamn till SLUTLIG.",
        effects: { tydlighet: 1, delaktighet: -1 },
        tag: "decide",
        reaction: "check",
        mail: { from: "mira", text: "Samsyn har en beställare. De andra två vill veta vem som visste." },
      },
      {
        prompt: "Vi tre och ni två sätter oss i morgon och landar det tillsammans.",
        response: "Tillsammans. Okej. Jag bokar rummet, du bokar personerna. Om det blir tre beställare även efter det så säger jag upp mig.",
        effects: { delaktighet: 1, trygghet: 1 },
        tag: "together",
        reaction: "calendar",
        mail: { from: "goran", text: "Möte i morgon, med alla som berörs. Jag tänker lyssna med ena örat." },
      },
      {
        prompt: "Vi låter det ligga till strategidagen.",
        response: "Strategidagen är i november. Det är ett ja till alla tre. Jag skapar en mapp som heter SLUTLIG_9.",
        effects: { tydlighet: -1 },
        tag: "postpone",
        reaction: "zzz",
        mail: { from: "nadja", text: "Samsyn tas på strategidagen! Jag har redan beställt nyckelband." },
      },
    ],
  },
];

export interface Archetype {
  name: string;
  title: string;
  summary: string;
  // First matching tag adds a closing line; "*" is the fallback.
  summaryIf?: Array<[tag: string, line: string]>;
  cost: string;
  research: string;
  // One verified pointer per archetype; sources in STORY.md.
  reading: string;
}

// The key is also the address of the archetype's share page (/kontoret/dirigenten/) and the name of its card.
export type ArchetypeSlug = "dirigenten" | "diplomaten" | "kaptenen" | "motesbokaren";
export const archetypes: Record<ArchetypeSlug, Archetype> = {
  dirigenten: {
    name: "DIRIGENTEN",
    title: "Tydligt vad som gäller, tryggt att säga emot",
    summary: "Du säger vad som gäller och gör det säkert att säga emot. Folk vet vem som bestämmer och vågar berätta vad som inte fungerar.",
    summaryIf: [["listen", "Göran tog av sig hörlurarna."], ["*", "Göran har hörlurarna på, men han tittade upp."]],
    cost: "Kostnaden är tid. Att både bestämma och lyssna tar längre än att göra en av sakerna. Första dagen hann du med ett projekt.",
    research: "Edmondson kallar kombinationen höga krav och psykologisk trygghet för lärandezonen. Trygghet utan krav blir bekvämlighet, krav utan trygghet blir ångest. Team lär sig bara i rutan där båda finns.",
    reading: "Läs vidare: Amy C. Edmondson, The Fearless Organization: Psykologisk trygghet på jobbet (Sanoma Utbildning 2019).",
  },
  diplomaten: {
    name: "DIPLOMATEN",
    title: "Tryggt att säga emot, otydligt vad som gäller",
    summary: "Alla känner sig hörda. Alla tycker om dig.",
    summaryIf: [["decide", "Samsyn fick en beställare klockan 15:50. De andra två känner sig sedda ändå."], ["*", "Samsyn har fortfarande tre beställare, men nu tre beställare som känner sig sedda."]],
    cost: "Kostnaden är beslut som aldrig tas. Trygghet utan riktning blir efter ett tag sin egen sorts otrygghet: ingen vet vad som händer, men alla har fått prata om det.",
    research: "Rollotydlighet är en av de mest belagda källorna till arbetsrelaterad stress, från Kahn 1964 till dagens metaanalyser. Att bli lyssnad på kompenserar inte för att inte veta vad som gäller.",
    reading: "Läs vidare: Kim Scott, Radical Candor (St. Martin's Press 2017), särskilt kapitlet om ruinous empathy.",
  },
  kaptenen: {
    name: "KAPTENEN",
    title: "Tydligt vad som gäller, otryggt att säga emot",
    summary: "Beslut tas. Snabbt. Ingen sa emot i dag, och det är inte samma sak som att alla höll med.",
    summaryIf: [["push", "Göran har hörlurarna på, och Mira vidarebefordrar inte längre."], ["pm", "Göran skickade PM_grund_v3 igen. Ingen har öppnat det."], ["soothe", "Mira la in dig i mejltråden."]],
    cost: "Kostnaden är information. När det inte lönar sig att säga obekväma saker slutar folk göra det, och du får veta om problemen sist, i stället för först.",
    research: "När Edmondson studerade vårdavdelningar 1996 hade de med bäst ledarskap och relationer flest rapporterade medicineringsfel, inte färst. Inte för att de gjorde fler, utan för att de vågade säga det.",
    reading: "Läs vidare: Amy C. Edmondson, Strategies for Learning from Failure, Harvard Business Review, april 2011.",
  },
  motesbokaren: {
    name: "MÖTESBOKAREN",
    title: "Otydligt vad som gäller, otryggt att säga emot",
    summary: "Samsyn har tre beställare. Alla tre känner sig lyssnade på, ingen av dem vet av vem.",
    summaryIf: [["meeting", "Du har bokat ett möte. Nadja har gjort en agenda. Göran kommer inte."], ["spin", "Nyhetsbrevet säger att allt går bra. Göran har läst det."], ["postpone", "Strategidagen är i november. Mappen heter SLUTLIG_9."], ["*", "Ingenting gick sönder i dag. Ingenting blev bestämt heller."]],
    cost: "Kostnaden är att organisationen fortsätter exakt som förut, fast med en ny person att vara besviken på. Det är den vanligaste första dagen som chef.",
    research: "Passivt ledarskap är inte noll ledarskap. I en norsk studie med 2 273 anställda hängde låt gå-ledarskap ihop med mer rollkonflikt, rollotydlighet och mobbning på jobbet.",
    reading: "Läs vidare: Skogstad m.fl., The Destructiveness of Laissez-Faire Leadership Behavior, Journal of Occupational Health Psychology 12(1), 2007.",
  },
};

export interface Verdict {
  slug: ArchetypeSlug;
  archetype: Archetype;
  summary: string;
  // One plain sentence per axis: what you did, not a number.
  axes: Array<[label: string, line: string]>;
}

const axisLines: Record<Axis, [high: string, mid: string, low: string]> = {
  tydlighet: ["Du sa vem som bestämmer, och stod för det.", "Du sa vad som gäller när du blev pressad.", "Du lät det vara öppet. Alla tolkade det olika."],
  trygghet: ["Folk sa obekväma saker till dig och fick det inte tillbaka.", "Vissa vågade. Göran avvaktar.", "Det lönade sig inte att säga emot i dag."],
  delaktighet: ["Du frågade innan du bestämde.", "Du frågade ibland. Ingen vet riktigt när.", "Du bestämde innan du frågade."],
};

export function evaluate(state: StoryState): Verdict {
  const { tydlighet, trygghet } = state.scores;
  const clear = tydlighet >= 2;
  const safe = trygghet >= 2;
  const slug: ArchetypeSlug = clear && safe ? "dirigenten" : safe ? "diplomaten" : clear ? "kaptenen" : "motesbokaren";
  const archetype = archetypes[slug];
  const extra = archetype.summaryIf?.find(([tag]) => tag === "*" || state.tags.has(tag))?.[1];
  const axes = (Object.keys(axisLines) as Axis[]).map((axis): [string, string] => {
    const score = state.scores[axis];
    return [axis, axisLines[axis][score >= 2 ? 0 : score >= 0 ? 1 : 2]];
  });
  return { slug, archetype, summary: extra ? `${archetype.summary} ${extra}` : archetype.summary, axes };
}

export function createState(): StoryState {
  return { scores: { tydlighet: 0, trygghet: 0, delaktighet: 0 }, tags: new Set() };
}

export function openerFor(dilemma: Dilemma, state: StoryState): string {
  return dilemma.openerIf?.find(([tag]) => state.tags.has(tag))?.[1] ?? dilemma.opener;
}

export function applyChoice(state: StoryState, choice: Choice): void {
  state.tags.add(choice.tag);
  for (const [axis, delta] of Object.entries(choice.effects) as [Axis, number][]) state.scores[axis] += delta;
}
