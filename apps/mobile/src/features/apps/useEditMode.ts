// Runs the apps grid's edit mode (EditMode.ts) on a screen: the reducer, the delete alert and the optimistic delete,
// Android's back button, leaving edit mode when the Apps tab loses focus, and the trash's place on screen for the
// drag (a shared value, read every frame on the UI thread).
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { AccessibilityInfo, BackHandler } from "react-native";
import { useSharedValue, type SharedValue } from "react-native-reanimated";

import { identityHref } from "@/features/structure/IdentityEditor";
import { ApiFailure } from "@/lib/api/client";
import { useRemoveApp } from "@/lib/api/queries/apps";
import { confirmDestructive } from "@/ui/alerts";
import { label } from "@/ui/copy";
import { useAppsEdit } from "@/store/apps-edit";
import { haptic } from "@/ui/haptics";

import type { AppWithCollections } from "./AppCard";
import { editReducer, handlesBack, IDLE, type EditState } from "./EditMode";

export type TrashRect = { x: number; y: number; width: number; height: number };

/** What a card calls. Stable for the life of the screen, so memoised cards and their gestures are not rebuilt. */
export type EditActions = {
  hold: (slug: string) => void;
  pickUp: (slug: string) => void;
  moved: () => void;
  overTrash: (over: boolean) => void;
  drop: (onTrash: boolean) => void;
  openMenu: (slug: string) => void;
  closeMenu: () => void;
  askDelete: (slug: string) => void;
  editIdentity: (slug: string) => void;
  done: () => void;
  dismissError: () => void;
};

export type EditMode = { state: EditState; actions: EditActions; trash: SharedValue<TrashRect | null> };

export function useEditMode(apps: AppWithCollections[]): EditMode {
  const router = useRouter();
  const [state, dispatch] = useReducer(editReducer, IDLE);
  const trash = useSharedValue<TrashRect | null>(null);
  const remove = useRemoveApp();
  const setEditing = useAppsEdit((s) => s.setEditing);
  // The alert reads the apps as they are when it is answered, not as they were when it opened.
  const appsRef = useRef(apps);
  useEffect(() => {
    appsRef.current = apps;
  });

  const actions = useMemo<EditActions>(
    () => ({
      hold: (slug) => {
        haptic.light();
        dispatch({ type: "hold", slug });
      },
      pickUp: (slug) => {
        haptic.light();
        dispatch({ type: "pickUp", slug });
      },
      moved: () => dispatch({ type: "moved" }),
      overTrash: (over) => {
        if (over) haptic.selection();
        dispatch({ type: "overTrash", over });
      },
      drop: (onTrash) => {
        // The trash catching the card is the heavy landing.
        if (onTrash) haptic.medium();
        dispatch({ type: "drop", onTrash });
      },
      openMenu: (slug) => dispatch({ type: "openMenu", slug }),
      closeMenu: () => dispatch({ type: "closeMenu" }),
      askDelete: (slug) => dispatch({ type: "askDelete", slug }),
      editIdentity: (slug) => {
        dispatch({ type: "closeMenu" });
        router.push(identityHref(slug));
      },
      done: () => dispatch({ type: "done" }),
      dismissError: () => dispatch({ type: "dismissError" }),
    }),
    [router],
  );

  // The shell hides the tab bar while the grid shakes, and gets it back when the screen goes.
  useEffect(() => setEditing(state.editing), [state.editing, setEditing]);
  useEffect(() => () => setEditing(false), [setEditing]);

  // Leaving the Apps tab (or the screen) ends edit mode, as on the Home Screen.
  useFocusEffect(useCallback(() => () => dispatch({ type: "done" }), []));

  const backIsOurs = handlesBack(state);
  useEffect(() => {
    if (!backIsOurs) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      dispatch({ type: "back" });
      return true;
    });
    return () => sub.remove();
  }, [backIsOurs]);

  // The delete alert, once per app asked about. Confirmed, the app leaves the grid at once (useRemoveApp); refused by
  // the server, it comes back and the grid says why.
  const { mutate } = remove;
  useEffect(() => {
    const slug = state.confirm;
    if (!slug) return;
    const app = appsRef.current.find((a) => a.slug === slug);
    if (!app) {
      dispatch({ type: "cancelDelete" });
      return;
    }
    let live = true;
    void confirmDestructive(
      label`Delete “${app.name}”?`,
      "Its tables, entries, recordings and views will be removed for good.",
      "Delete App",
      { verbatim: true },
    ).then((ok) => {
      if (!live) return;
      if (!ok) {
        dispatch({ type: "cancelDelete" });
        return;
      }
      dispatch({ type: "deleted", slug, left: appsRef.current.filter((a) => a.slug !== slug).length });
      mutate(
        { slug, name: app.name },
        {
          onSuccess: () => {
            haptic.success();
            AccessibilityInfo.announceForAccessibility(`${app.name} deleted`);
          },
          onError: (e) => {
            haptic.error();
            dispatch({
              type: "deleteFailed",
              message: `${app.name} is back in your apps. ${
                e instanceof ApiFailure ? e.message : "Check your connection, then try again."
              }`,
            });
          },
        },
      );
    });
    return () => {
      live = false;
    };
  }, [state.confirm, mutate]);

  return { state, actions, trash };
}
