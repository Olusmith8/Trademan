"use client";
import { useState } from "react";
import { CATEGORIES, SKILLS } from "@/lib/catalog";

/** Post-a-job: choose the trade, then (optionally) the kind of job within it. The server re-checks the pair. */
export function TradeSkillPicker({ initialCategory }: { initialCategory?: string }) {
  const [category, setCategory] = useState(CATEGORIES.some((c) => c.slug === initialCategory) ? initialCategory! : "");
  const [skill, setSkill] = useState("");
  const skills = category ? SKILLS[category] ?? [] : [];
  return (
    <>
      <div>
        <label className="label">Trade</label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {CATEGORIES.map((c) => (
            <label key={c.slug} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-2 text-sm has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50">
              <input type="radio" name="category" value={c.slug} checked={category === c.slug} onChange={() => { setCategory(c.slug); setSkill(""); }} required className="accent-brand-600" /> {c.icon} {c.name}
            </label>
          ))}
        </div>
      </div>
      {skills.length > 0 && (
        <div>
          <label className="label" htmlFor="skill">What kind of job? <span className="muted font-normal">(optional)</span></label>
          <select id="skill" name="skill" value={skill} onChange={(e) => setSkill(e.target.value)} className="input">
            <option value="">Not sure / something else</option>
            {skills.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <p className="muted mt-1 text-xs">We send your job first to local trades who specialise in this.</p>
        </div>
      )}
    </>
  );
}
