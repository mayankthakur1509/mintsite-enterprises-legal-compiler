import React from "react";
import { hydrateRoot } from "react-dom/client";
import VFLP_Template from "../components/VFLP_Template";

const props = window.__INITIAL_PROPS__;

hydrateRoot(
    document.getElementById("root"),
    <VFLP_Template {...props} />
);
