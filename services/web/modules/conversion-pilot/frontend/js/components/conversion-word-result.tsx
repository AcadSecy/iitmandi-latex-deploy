import { useTranslation } from "react-i18next";
import { OLModalBody, OLModalFooter } from "@/shared/components/ol/ol-modal";
import OLButton from "@/shared/components/ol/ol-button";
import Notification from "@/shared/components/notification";
import { type ConversionJob, wordUrl } from "../util/conversion-api";

// The end of "PDF to Word": the download, and what to compare with the original
export default function ConversionWordResult({
  job,
  onClose,
}: {
  job: ConversionJob;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const notices = (job.pages ?? []).flatMap((page) => page.notices);
  return (
    <>
      <OLModalBody>
        <Notification
          type="success"
          ariaLive="polite"
          className="mb-3"
          content={t("pdf_to_word_ready", { name: job.fileName })}
        />
        {notices.length > 0 ? (
          <>
            <h4 className="conversion-pilot-word-heading">
              {t("pdf_to_word_check")}
            </h4>
            <ul className="conversion-pilot-word-notes">
              {notices.map(({ page, code, message }, index) => (
                <li key={`${page}-${code}-${index}`}>{message}</li>
              ))}
            </ul>
          </>
        ) : (
          <p>{t("pdf_to_word_no_notes")}</p>
        )}
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onClose}>
          {t("close")}
        </OLButton>
        <OLButton variant="primary" href={wordUrl(job.id)} download>
          {t("pdf_to_word_download")}
        </OLButton>
      </OLModalFooter>
    </>
  );
}
