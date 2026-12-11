import React from 'react';
import { MODE_CATALOG } from '../chess/types.ts';

export const RulesSection: React.FC = () => {
  return (
    <section id="rules-section" className="mt-16 pt-12 border-t border-white/10">
      <div className="max-w-3xl mb-8">
        <h2 className="font-display text-3xl font-bold text-slate-100 tracking-tight">
          Правила тактичних режимів
        </h2>
        <p className="mt-2 text-sm text-slate-400 leading-relaxed">
          Кожен режим докорінно змінює дебютну підготовку, темп атаки та роль короля на дошці.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {MODE_CATALOG.map((mode, idx) => (
          <div
            key={mode.id}
            className="p-6 rounded-xl bg-[#161D26] border border-white/8 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center gap-2 text-xs text-amber-400/90 font-medium mb-2">
                <span className="font-mono-tabular">0{idx + 1}.</span>
                <span aria-hidden="true">·</span>
                <span>{mode.subtitle}</span>
              </div>
              <h3 className="text-lg font-semibold text-slate-100 mb-2">
                {mode.title}
              </h3>
              <p className="text-sm text-slate-400 leading-relaxed mb-4">
                {mode.description}
              </p>
            </div>
            <ul className="space-y-2 border-t border-white/8 pt-4">
              {mode.rules.map((rule, rIdx) => (
                <li
                  key={rIdx}
                  className="text-xs text-slate-300 leading-relaxed flex items-start gap-2"
                >
                  <span className="text-amber-400 font-mono-tabular mt-0.5">—</span>
                  <span>{rule}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
};
