import { useI18n } from "@/shell/i18n";

export function McpCopyFallback({ instruction }: { instruction: string }) {
  const { t } = useI18n();
  return (
    <textarea
      className="om-field w-full"
      aria-label={t("Creation instruction")}
      readOnly
      rows={5}
      value={instruction}
      onFocus={(event) => event.currentTarget.select()}
    />
  );
}
