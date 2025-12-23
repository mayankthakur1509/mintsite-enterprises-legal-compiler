// -------------------------------
// MintSite Compiler v4.0.2
// YAML → Semantic Model → Page Bundles
// -------------------------------

import fs from "fs";
import path from "path";
import yaml from "js-yaml";

// -------------------------------
// LOAD YAML DIRECTORY
// -------------------------------
export function loadYAML(dir) {
  const files = fs.readdirSync(dir);
  const out = {};

  files.forEach(f => {
    if (f.endsWith(".yaml")) {
      const raw = fs.readFileSync(path.join(dir, f), "utf8");
      const key = f.replace(".yaml", "");
      out[key] = yaml.load(raw);
    }
  });

  return out;
}

// -------------------------------
// SEMANTIC MODEL BUILDER
// -------------------------------
// export function buildSemanticModel(y) {
//   return {
//     site: y.site,
//     lawyers: y.lawyers || [],
//     practices: y.practice_areas || [],
//     value_map: y.value_map || [],
//     outcomes: y.outcomes || [],
//     case_studies: y.case_studies || [],
//   };
// }

//changes
export function buildSemanticModel(y) {
  return {
    site: y.site?.site || {},
    lawyers: y.lawyers?.lawyers || [],
    practices: y.practice_areas?.practice_areas || [],
    value_map: y.value_map?.value_map || [],
    outcomes: y.outcomes?.outcomes || [],
    case_studies: y.case_studies?.case_studies || [],
  };
}


// -------------------------------
// PAGE GENERATION
// -------------------------------
export function generatePages(model) {
  const pages = [];
  const routes = [];

  // -------------------------------
  // Firm Root Pages
  // -------------------------------
  pages.push({
    route: "/",
    component: "AuthorityPage",
    props: model
  });
  routes.push("/");

  // -------------------------------
  // Lawyer Pages
  // -------------------------------
  model.lawyers.forEach(lawyer => {
    const base = `/lawyers/${lawyer.id}`;

    pages.push({
      route: base,
      component: "LawyerProfile",
      props: { lawyer, model }
    });

    routes.push(base);

    // Lawyer Practice Pages
    // lawyer.practices?.forEach(pr => {
    //   const practice = model.practices.find(p => p.id === pr);
    //   if (!practice) return;

    //   const pracRoute = `${base}/${practice.id}`;
    //   pages.push({
    //     route: pracRoute,
    //     component: "PracticePage",
    //     props: { lawyer, practice, model }
    //   });

    //   routes.push(pracRoute);

    //   // Persona VFLPs per practice
    //   (model.site.personas || []).forEach(persona => {
    //     const pRoute = `${pracRoute}/vflp/${persona.id}`;
    //     pages.push({
    //       route: pRoute,
    //       component: `VFLP_${persona.id.toUpperCase()}`,
    //       props: { persona, lawyer, practice, model }
    //     });
    //     routes.push(pRoute);
    //   });
    // });

    // Lawyer Practice Pages
    lawyer.practices?.forEach(pr => {
      const practice = model.practices.find(p => p.id === pr);
      if (!practice) return;

      const pracRoute = `${base}/${practice.id}`;

      // Collect all lawyers for this practice
      const practiceLawyers = model.lawyers.filter(l => l.practices?.includes(pr));

      // Collect all personas
      const personas = model.site.personas || [];

      pages.push({
        route: pracRoute,
        component: "PracticePage",
        props: { practice, lawyers: practiceLawyers, personas }
      });

      routes.push(pracRoute);

      // Persona VFLPs per practice
      personas.forEach(persona => {
        const pRoute = `${pracRoute}/vflp/${persona.id}`;
        pages.push({
          route: pRoute,
          component: `VFLP_${persona.id.toUpperCase()}`,
          props: { persona, lawyer, practice, model }
        });
        routes.push(pRoute);
      });
    });


  });

  return { pages, routes };
}

// -------------------------------
// MAIN COMPILE FUNCTION
// -------------------------------
export function compile(YAML_DIR) {
  const y = loadYAML(YAML_DIR);
  const model = buildSemanticModel(y);
  const { pages, routes } = generatePages(model);

  return {
    model,
    pages,
    routes,
    timestamp: new Date().toISOString()
  };
}


// -------------------------------
// FORCE CLI EXECUTION (DEBUG SAFE)
// -------------------------------
console.log("🚀 Compiler started");

const YAML_DIR = path.resolve("./yaml");
const DIST_FILE = path.resolve("./dist/manifest.json");

const out = compile(YAML_DIR);

console.log("🧠 Lawyers:", out.model.lawyers.length);
console.log("🧠 Practices:", out.model.practices.length);
console.log("🧠 Personas:", out.model.site.personas?.length || 0);

fs.writeFileSync(
  DIST_FILE,
  JSON.stringify(
    {
      pages: out.pages,
      routes: out.routes,
      timestamp: out.timestamp
    },
    null,
    2
  )
);

console.log("✅ Manifest generated with", out.pages.length, "pages");
console.log("📄 Output:", DIST_FILE);

