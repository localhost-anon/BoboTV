export function makeChallenge(randFn) {
  const r = randFn || Math.random;
  const a = 2 + Math.floor(r() * 8);
  const b = 2 + Math.floor(r() * 8);
  return { a: a, b: b };
}

export function checkAnswer(challenge, input) {
  if (input === "" || input === null || input === undefined) return false;
  return Number(input) === challenge.a * challenge.b;
}
