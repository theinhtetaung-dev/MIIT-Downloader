"use client";
import { useEffect, useState } from "react";
import { liveQuery } from "dexie";
import { syncEngine } from "@/lib/sync/engine";

export function useLiveData<T>(query: () => Promise<T>, initial: T) {
  return useLiveDataStatus(query, initial).data;
}

export function useLiveDataStatus<T>(query: () => Promise<T>, initial: T) {
  const [state, setState] = useState<{ data: T; loading: boolean }>({ data: initial, loading: true });
  useEffect(() => {
    const subscription = liveQuery(query).subscribe({
      next: (data) => setState({ data, loading: false }),
      error: () => setState((prev) => ({ ...prev, loading: false })),
    });
    return () => subscription.unsubscribe();
  }, []);
  return state;
}

export function useSyncState() {
  const [state, setState] = useState(() => syncEngine.getState());
  useEffect(() => syncEngine.subscribe(setState), []);
  return state;
}
