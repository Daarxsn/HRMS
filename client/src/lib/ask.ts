// Finds the answers to a typed question. It runs in the browser, so nothing typed is sent anywhere.
// It only matches words: when too little of the question is known, it says so by finding nothing.
export type Answer = {
  id: string;
  group: string;
  question: string;
  words: string;
  text: string[];
  link?: { to: string; label: string };
};

const FILLER = new Set(
  `a about after all am an and any are as at be been by came can cant could did do does dont for from get
  got had has have hr how i if im in is it its just let like many me much my need no not now of off on
  one or our out please should so some than thank thanks that the their them then there these they
  this to up us want was we were what whats when where which who why will with would you your`.split(
    /\s+/,
  ),
);
// Only when a question has nothing else in it, such as "time off".
const WEAK = new Set(
  'day days time take off out work working company today yesterday morning'.split(' '),
);

const stem = (word: string) =>
  word.length > 4
    ? word
        .replace(/ies$/, 'y')
        .replace(/(ing|ed|es|s)$/, '')
        .replace(/e$/, '')
    : word;

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/wi-fi/g, 'wifi')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** One letter wrong, missing or extra, or two swapped, in a word long enough to be sure about. */
function nearly(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length)
    return (
      a.slice(i + 1) === b.slice(i + 1) ||
      (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
    );
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.slice(i) === long.slice(i + 1);
}

/** The answers that fit a question, best first. Empty when none fits well enough. */
export function findAnswers(answers: Answer[], question: string, most = 4): Answer[] {
  const typed = [...new Set(wordsOf(question))].filter((word) => word.length > 1);
  let asked = typed.filter((word) => !FILLER.has(word) && !WEAK.has(word));
  if (!asked.length) asked = typed.filter((word) => WEAK.has(word));
  if (!asked.length) return [];
  const stems = asked.map(stem);
  const cards = answers.map((answer) => ({
    answer,
    title: wordsOf(answer.question).map(stem),
    words: wordsOf(answer.words).map(stem),
    exact: new Set(wordsOf(`${answer.question} ${answer.words}`)),
  }));
  const hit = (list: string[], word: string) =>
    list.some((other) => nearly(other, word) || (word.length > 3 && other.startsWith(word)));
  // A word that is in most answers, such as "leave", says less than one that is in a few.
  const worth = stems.map((word, i) => {
    const found = cards.filter((c) => hit(c.title, word) || hit(c.words, word)).length;
    return { word, typed: asked[i], found, value: Math.log(1 + cards.length / Math.max(1, found)) };
  });
  const total = worth.reduce((sum, w) => sum + w.value, 0);
  return cards
    .map(({ answer, title, words, exact }) => {
      let covered = 0;
      let score = 0;
      for (const { word, typed: spelled, found, value } of worth) {
        if (!found) continue;
        const inTitle = hit(title, word);
        if (!inTitle && !hit(words, word)) continue;
        covered += value;
        // "shorts" fits a dress code better than "short" fits a working day.
        score += value * (1 + (inTitle ? 0.6 : 0) + (exact.has(spelled) ? 0.1 : 0));
      }
      return { answer, covered: covered / total, score };
    })
    .filter((r) => r.covered >= 0.4)
    .sort((a, b) => b.score - a.score)
    .filter((r, _, all) => r.score >= all[0].score * 0.5)
    .slice(0, most)
    .map((r) => r.answer);
}
