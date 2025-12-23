import compiled from "../dist/manifest.json";

export function resolveRoute(path, persona) {
  // exact match
  const page = compiled.pages.find(p => p.route === path);
  if (page) return page;

  // pattern: /lawyers/:id
  const lawyerMatch = path.match(/^\/lawyers\/([^\/]+)$/);
  if (lawyerMatch) {
    return compiled.pages.find(
      p => p.route.startsWith(`/lawyers/${lawyerMatch[1]}`) && p.route.indexOf("/vflp/") === -1
    );
  }

  // pattern: /lawyers/:id/:practice/vflp/:persona
  const v = path.match(/^\/lawyers\/([^\/]+)\/([^\/]+)\/vflp\/([^\/]+)$/);
  if (v) {
    const [_, lawyerId, practiceId, personaId] = v;
    return compiled.pages.find(
      p =>
        p.route === `/lawyers/${lawyerId}/${practiceId}/vflp/${personaId}`
    );
  }

  return null;
}
