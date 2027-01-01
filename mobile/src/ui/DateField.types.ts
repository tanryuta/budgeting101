export type DateFieldProps = {
  label: string;
  /** 'YYYY-MM-DD', or '' when no date is chosen. */
  value: string;
  onChange: (day: string) => void;
  /** Earliest day that can be chosen. */
  min?: string;
  first?: boolean;
};
