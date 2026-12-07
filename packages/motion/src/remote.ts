import { useState } from "react";
import { jsx } from "react/jsx-runtime";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { createBrowserRouter } from "react-router";

export { mount } from "./App";
export const sharedReferences = { useState, jsx, createPortal, createRoot, createBrowserRouter };
