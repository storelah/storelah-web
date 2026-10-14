// Native modules the foundation renders through. Feature tasks add their mocks under __mocks__/ (03-ARCHITECTURE.md).
import "react-native-gesture-handler/jestSetup";

jest.mock("react-native-keyboard-controller", () => require("react-native-keyboard-controller/jest"));
