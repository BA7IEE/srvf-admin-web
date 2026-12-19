export function registrationIsRejectable(status: string): boolean {
  return status === "pending" || status === "waitlisted";
}

export function registrationIsCancellable(status: string): boolean {
  return status === "pending" || status === "pass" || status === "waitlisted";
}
