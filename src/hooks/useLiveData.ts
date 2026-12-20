"use client";
import { useEffect, useState } from "react";
import { liveQuery } from "dexie";
export function useLiveData<T>(query: () => Promise<T>, initial: T) {
  const [value, setValue] = useState(initial);
  useEffect(() => { const subscription = liveQuery(query).subscribe({ next: setValue }); return () => subscription.unsubscribe(); }, []);
  return value;
}
