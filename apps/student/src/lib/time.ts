/** 754 → "13 min", 7380 → "2 h 3 min" */
export function length(seconds: number): string {
  const m = Math.max(1, Math.round(seconds / 60))
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`
}

export const lessons = (n: number) => `${n} lesson${n === 1 ? "" : "s"}`
