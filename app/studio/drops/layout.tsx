import type {ReactNode} from "react";
import {PublicationMode} from "./publication-mode";

export default function DropsLayout({children}:{children:ReactNode}){
  return <PublicationMode enabled={process.env.HD_CATALOG_TEST==="1"}>{children}</PublicationMode>;
}
