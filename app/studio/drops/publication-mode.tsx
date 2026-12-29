"use client";
import {createContext,useContext,type ReactNode} from "react";

const Mode=createContext(false);
export function PublicationMode({enabled,children}:{enabled:boolean;children:ReactNode}){
  return <Mode.Provider value={enabled}>{children}</Mode.Provider>;
}
export function usePublicationMode(){return useContext(Mode);}
