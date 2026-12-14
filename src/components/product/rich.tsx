import { Fragment, type ReactNode } from "react";

/**
 * Puts a React node where `{name}` sits in a translated sentence, e.g.
 *   rich(t("product.reviewForm.loginToReview"), "link", <Link …>{t("product.reviewForm.loginLink")}</Link>)
 * so word order follows the language. Call t() without that variable so the placeholder is kept.
 */
export function rich(text: string, name: string, node: ReactNode): ReactNode {
  const token = `{${name}}`;
  const i = text.indexOf(token);
  if (i < 0) return text;
  return (
    <Fragment>
      {text.slice(0, i)}
      {node}
      {text.slice(i + token.length)}
    </Fragment>
  );
}
