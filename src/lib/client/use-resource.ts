"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";

/** Loads one API resource and exposes loading, error and reload. */
export function useResource<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);
    api<T>(url).then(
      (value) => active && setData(value),
      (e: Error) => active && setError(e.message),
    );
    return () => {
      active = false;
    };
  }, [url, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, loading: !data && !error, reload, setData };
}
