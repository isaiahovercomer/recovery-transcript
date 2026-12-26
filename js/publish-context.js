let projectOf = () => null;
export function bindProject(fn) { projectOf = fn; }
export function currentPublishProject() { return projectOf(); }
