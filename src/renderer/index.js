import React from "react";
import ReactDOMServer from "react-dom/server";

import AuthorityPage from "../components/AuthorityPage.jsx";
import LawyerProfile from "../components/LawyerProfile.jsx";
import PracticePage from "../components/PracticePage.jsx";
import VFLP_CFO from "../components/VFLP_CFO.jsx";
import VFLP_CEO from "../components/VFLP_CEO.jsx";
import VFLP_GC from "../components/VFLP_GC.jsx";
import VFLP_TAX_DIRECTOR from "../components/VFLP_TAX_DIRECTOR.jsx";

const COMPONENT_MAP = {
    AuthorityPage,
    LawyerProfile,
    PracticePage,
    VFLP_CFO,
    VFLP_CEO,
    VFLP_GC,
    VFLP_TAX_DIRECTOR,
};

export async function render(componentName, props) {
    const Component = COMPONENT_MAP[componentName];

    if (!Component) {
        return `<h1>Unknown component: ${componentName}</h1>`;
    }

    const element = React.createElement(Component, props);

    return ReactDOMServer.renderToString(element);
}
