export function paylinkOpenCount(body: string | null | undefined): number {
  const match = String(body || "").trim().match(/^(\d+)/);
  return match ? Number(match[1]) : 0;
}

export function paylinkOpenBody(count: number): string {
  const times = count <= 1 ? "1 ouverture" : `${count} ouvertures`;
  return `${times}. Personne n'a encore payé. Renvoyez le lien.`;
}
