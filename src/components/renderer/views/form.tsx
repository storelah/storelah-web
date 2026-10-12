/** form: no data to load; drawn at once. */
import { FormComponent } from "../FormComponent";
import { defineView } from "./view";

export const formView = defineView("form", {
  skeleton: () => ({ lines: 3 }),
  render: (_data, { title, config, col }) => <FormComponent title={title} config={config} collection={col} />,
});
