"use client";
import { useEffect, useState } from "react";
import { liveQuery } from "dexie";
import { syncEngine } from "@/lib/sync/engine";

export function useLiveData<T>(query: () => Promise<T>, initial: T) {
  const [value, setValue] = useState(initial);
  useEffect(() => { const subscription = liveQuery(query).subscribe({ next: setValue }); return () => subscription.unsubscribe(); }, []);
  return value;
}

export function useSyncState() {
  const [state, setState] = useState(() => syncEngine.getState());
  useEffect(() => syncEngine.subscribe(setState), []);
  return state;
}
