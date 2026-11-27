/** project name -> the project it is a newer version of. */
export type ProjectLinks = Record<string, string>;

/** The earlier versions of a project, nearest first (Tide Tables -> ["Salt Marsh", ...]). Stops at any loop. */
export function earlierVersions(project: string, links: ProjectLinks): string[] {
  const out: string[] = [];
  const seen = new Set([project]);
  for (let p = links[project]; p && !seen.has(p); p = links[p]) {
    out.push(p);
    seen.add(p);
  }
  return out;
}

/** Why `project` can't be marked a newer version of `predecessor`, or '' if it can. */
export function linkProblem(project: string, predecessor: string, links: ProjectLinks): string {
  if (!project || !predecessor) return 'Both projects need a name.';
  if (project === predecessor) return 'A project can’t be a version of itself.';
  if (earlierVersions(predecessor, links).includes(project)) {
    return `"${predecessor}" is already a newer version of "${project}".`;
  }
  return '';
}
