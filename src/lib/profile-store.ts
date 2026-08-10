"use client";

import { useEffect, useState } from "react";
import { USER_PROFILE } from "./mock-data";
import { markLocalChange } from "./auth/local-state";
import type { UserProfile } from "./types";

const STORAGE_KEY = "ia-user-profile";

export function useProfile() {
  const [profile, setProfile] = useState<UserProfile>(USER_PROFILE);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setProfile(JSON.parse(raw));
    } catch {
      // fall back to mock default
    }
    setLoaded(true);
  }, []);

  function update(next: UserProfile) {
    setProfile(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      markLocalChange();
    } catch {
      // non-critical for a prototype
    }
  }

  return { profile, update, loaded };
}
