"use client";

import { createContext, useContext, useState, useCallback, useMemo, useEffect, type ReactNode } from "react";

interface PageContextValue {
  pageLabel: string;
  ticker?: string;
}

interface PageContextApi extends PageContextValue {
  setPageContext: (ctx: PageContextValue) => void;
}

const PageContext = createContext<PageContextApi | null>(null);

export function PageContextProvider({ children }: { children: ReactNode }) {
  const [ctx, setCtx] = useState<PageContextValue>({ pageLabel: "Dashboard" });

  const setPageContext = useCallback((next: PageContextValue) => {
    setCtx((prev) => {
      if (prev.pageLabel === next.pageLabel && prev.ticker === next.ticker) return prev;
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({ ...ctx, setPageContext }),
    [ctx, setPageContext],
  );

  return <PageContext.Provider value={value}>{children}</PageContext.Provider>;
}

export function usePageContext() {
  const ctx = useContext(PageContext);
  if (!ctx) throw new Error("usePageContext must be used within PageContextProvider");
  return ctx;
}

/** Call from a page to announce what the user is currently looking at, so the AI chat widget can reference it. */
export function useAnnouncePage(pageLabel: string, ticker?: string) {
  const { setPageContext } = usePageContext();
  useEffect(() => {
    setPageContext({ pageLabel, ticker });
  }, [pageLabel, ticker, setPageContext]);
}
