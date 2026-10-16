// The apps grid's edit mode (web AppsGrid.tsx), as a pure reducer so its rules are tested without a screen:
//
//   idle ──hold a card──▶ editing, the card lifted and its menu open
//     editing ──move the held finger──▶ the menu closes, the card follows the finger
//     editing ──hold-and-move any card──▶ that card follows the finger
//     dragged card ──dropped on the trash──▶ waits there for the alert (confirm)
//     dragged card ──dropped elsewhere──▶ springs back
//     editing ──× badge or "Delete App"──▶ confirm
//     confirm ──cancelled──▶ editing ; ──deleted──▶ editing (idle when no app is left)
//     editing ──Done, Android back, leaving the tab──▶ idle
//
// Android's back closes the open menu first, then ends edit mode; while the alert is up it is the alert's.

/** How long a press must last to start edit mode, in ms (web HOLD_MS). */
export const HOLD_MS = 450;
/** In edit mode a card is picked up after this short a hold, so a swipe still scrolls the grid. */
export const PICK_UP_MS = 150;
/** Movement, in pt, past which the hold that opened the menu becomes a drag and closes it (web 2 × SLOP). */
export const MENU_SLOP = 16;
/** How far around the trash a drop still counts, in pt. */
export const TRASH_PAD = 28;
/** How much a lifted card grows, and how small it gets over the trash. */
export const LIFT_SCALE = 1.06;
export const TRASH_SCALE = 0.55;

export type EditState = {
  editing: boolean;
  /** The card under the finger. */
  dragging: string | null;
  /** The dragged card is over the trash. */
  overTrash: boolean;
  /** The app whose long-press menu is open. */
  menu: string | null;
  /** The app the delete alert asks about. */
  confirm: string | null;
  /** Why the last delete failed (the app is back in the grid). */
  failed: string | null;
};

export const IDLE: EditState = {
  editing: false,
  dragging: null,
  overTrash: false,
  menu: null,
  confirm: null,
  failed: null,
};

export type EditEvent =
  /** A card was held still for HOLD_MS outside edit mode. */
  | { type: "hold"; slug: string }
  /** A card was picked up in edit mode. */
  | { type: "pickUp"; slug: string }
  /** The held finger moved past MENU_SLOP. */
  | { type: "moved" }
  | { type: "overTrash"; over: boolean }
  /** The finger let go (or the gesture was cancelled: `onTrash` false). */
  | { type: "drop"; onTrash: boolean }
  /** The menu, opened another way (VoiceOver's actions). */
  | { type: "openMenu"; slug: string }
  | { type: "closeMenu" }
  /** The × badge, or the menu's "Delete App". */
  | { type: "askDelete"; slug: string }
  | { type: "cancelDelete" }
  /** The app is gone; `left` apps remain. */
  | { type: "deleted"; slug: string; left: number }
  | { type: "deleteFailed"; message: string }
  | { type: "dismissError" }
  /** Done, or the Apps tab lost focus. */
  | { type: "done" }
  /** Android's hardware back. */
  | { type: "back" };

export function editReducer(state: EditState, event: EditEvent): EditState {
  switch (event.type) {
    case "hold":
      return { ...state, editing: true, dragging: event.slug, overTrash: false, menu: event.slug, failed: null };
    case "pickUp":
      if (!state.editing || state.confirm) return state;
      return { ...state, dragging: event.slug, overTrash: false, menu: null };
    case "moved":
      return state.menu ? { ...state, menu: null } : state;
    case "overTrash":
      return state.dragging && state.overTrash !== event.over ? { ...state, overTrash: event.over } : state;
    case "drop":
      if (!state.dragging) return state;
      // A card dropped on the trash waits there until the alert is answered.
      if (event.onTrash) return { ...state, confirm: state.dragging, overTrash: true, menu: null };
      return { ...state, dragging: null, overTrash: false };
    case "openMenu":
      return { ...state, editing: true, menu: event.slug };
    case "closeMenu":
      return state.menu ? { ...state, menu: null } : state;
    case "askDelete":
      return { ...state, editing: true, confirm: event.slug, menu: null };
    case "cancelDelete":
      return { ...state, confirm: null, dragging: null, overTrash: false };
    case "deleted":
      return {
        ...state,
        confirm: null,
        dragging: null,
        overTrash: false,
        menu: state.menu === event.slug ? null : state.menu,
        editing: state.editing && event.left > 0,
      };
    case "deleteFailed":
      return { ...state, failed: event.message };
    case "dismissError":
      return state.failed ? { ...state, failed: null } : state;
    case "done":
      return state.confirm ? state : { ...IDLE, failed: state.failed };
    case "back":
      if (state.confirm) return state;
      if (state.menu) return { ...state, menu: null };
      return state.editing ? { ...IDLE, failed: state.failed } : state;
  }
}

/** Whether Android's back button is edit mode's to handle (otherwise it goes to navigation). */
export function handlesBack(state: EditState): boolean {
  return state.editing || state.menu !== null;
}

/** Whether a point (window coordinates) is on the trash, padded by TRASH_PAD. A worklet: the drag asks every frame. */
export function onTrash(rect: { x: number; y: number; width: number; height: number } | null, x: number, y: number) {
  "worklet";
  if (!rect || rect.width === 0) return false;
  return (
    x >= rect.x - TRASH_PAD &&
    x <= rect.x + rect.width + TRASH_PAD &&
    y >= rect.y - TRASH_PAD &&
    y <= rect.y + rect.height + TRASH_PAD
  );
}
