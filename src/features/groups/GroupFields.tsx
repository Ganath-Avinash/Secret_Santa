import { Field } from '../../components';
import type { GroupFormValues } from './shared';

type Errors = Partial<Record<keyof GroupFormValues, string>>;

/** The name, budget and date fields used by both "create" and "edit". */
export default function GroupFields({ values, errors, onChange, lockRules }: {
  values: GroupFormValues;
  errors: Errors;
  onChange: (patch: Partial<GroupFormValues>) => void;
  /** After the draw only dates and notes may change. */
  lockRules?: boolean;
}) {
  return (
    <div className="space-y-5">
      <Field label="Group name" value={values.name} error={errors.name} disabled={lockRules}
        onChange={(e) => onChange({ name: e.target.value })} autoComplete="off" />
      <div className="grid gap-5 sm:grid-cols-3">
        <Field label="Lowest gift amount" type="number" inputMode="numeric" min={0} value={values.budgetMin}
          error={errors.budgetMin} disabled={lockRules} onChange={(e) => onChange({ budgetMin: e.target.value })} />
        <Field label="Highest gift amount" type="number" inputMode="numeric" min={0} value={values.budgetMax}
          error={errors.budgetMax} disabled={lockRules} onChange={(e) => onChange({ budgetMax: e.target.value })} />
        <Field label="Currency" value={values.currency} error={errors.currency} disabled={lockRules} maxLength={3}
          hint="Three letters" onChange={(e) => onChange({ currency: e.target.value.toUpperCase() })} />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Wishlists due by" type="date" value={values.wishlistDeadline} error={errors.wishlistDeadline}
          onChange={(e) => onChange({ wishlistDeadline: e.target.value })} />
        <Field label="Draw date" type="date" value={values.drawDate} error={errors.drawDate}
          onChange={(e) => onChange({ drawDate: e.target.value })} />
      </div>
    </div>
  );
}
