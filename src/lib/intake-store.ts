"use client";

import { useEffect, useState } from "react";
import { FINANCIAL_INTAKE } from "./mock-data";
import { markLocalChange } from "./auth/local-state";
import type { FinancialIntake } from "./types";

const STORAGE_KEY = "ia-financial-intake";

export function useIntake() {
  const [intake, setIntake] = useState<FinancialIntake>(FINANCIAL_INTAKE);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setIntake(JSON.parse(raw));
    } catch {
      // fall back to mock default
    }
    setLoaded(true);
  }, []);

  function update(next: FinancialIntake) {
    setIntake(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      markLocalChange();
    } catch {
      // non-critical for a prototype
    }
  }

  return { intake, update, loaded };
}
