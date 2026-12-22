import type {
  ActivityChangePatch,
  PositionChange,
  SessionChange
} from "@/api/srvf-activity-publish-review";
import type { AdminSimpleDraftResponseDto } from "@/api/srvf-simple-activity";

type Session = Pick<
  AdminSimpleDraftResponseDto["session"],
  "startAt" | "preparationStartAt"
>;
type Position = Pick<
  AdminSimpleDraftResponseDto["position"],
  "startAt" | "endAt"
>;

// Preserve the preparation offset when the activity start changes.
export function simpleChangeChildren(
  patch: ActivityChangePatch,
  session: Session,
  position: Position
) {
  const nextSession: Pick<
    SessionChange,
    | "startAt"
    | "endAt"
    | "preparationStartAt"
    | "locationText"
    | "longitude"
    | "latitude"
    | "locationSupplement"
    | "capacity"
  > = {};
  const nextPosition: PositionChange = {};
  function shifted(value: string, from: string, to: string) {
    return new Date(
      Date.parse(value) + Date.parse(to) - Date.parse(from)
    ).toISOString();
  }
  if (patch.startAt !== undefined) {
    nextSession.startAt = patch.startAt;
    if (session.preparationStartAt !== null)
      nextSession.preparationStartAt = shifted(
        session.preparationStartAt,
        session.startAt,
        patch.startAt
      );
    if (position.startAt !== null) nextPosition.startAt = patch.startAt;
  }
  if (patch.endAt !== undefined) {
    nextSession.endAt = patch.endAt;
    if (position.endAt !== null) nextPosition.endAt = patch.endAt;
  }
  if (patch.location !== undefined) nextSession.locationText = patch.location;
  if (
    patch.locationLongitude !== undefined &&
    patch.locationLatitude !== undefined
  ) {
    nextSession.longitude = patch.locationLongitude;
    nextSession.latitude = patch.locationLatitude;
  }
  if (patch.locationSupplement !== undefined)
    nextSession.locationSupplement = patch.locationSupplement;
  if (patch.capacity !== undefined)
    nextSession.capacity = nextPosition.capacity = patch.capacity;
  return { session: nextSession, position: nextPosition };
}
