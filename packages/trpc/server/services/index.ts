import { JobsService, QueuedOtpSender } from "@repo/jobs";
import AccountsService from "@repo/services/accounts";
import AuthService from "@repo/services/auth";
import BankService from "@repo/services/bank";
import BillReaderService from "@repo/services/bill-reader";
import ContraService from "@repo/services/contra";
import ContraEditService from "@repo/services/contra/edit";
import DispatchingService from "@repo/services/dispatching";
import DrawingService from "@repo/services/drawing";
import DrawingEditService from "@repo/services/drawing/edit";
import DocumentService from "@repo/services/document";
import DueService from "@repo/services/due";
import LandlordService from "@repo/services/landlord";
import LenderService from "@repo/services/lender";
import OtherService from "@repo/services/other";
import OtherEditService from "@repo/services/other/edit";
import PartyService from "@repo/services/party";
import PaymentService from "@repo/services/payment";
import PaymentEditService from "@repo/services/payment/edit";
import PurchaseService from "@repo/services/purchase";
import SaleService from "@repo/services/sale";
import SaleEditService from "@repo/services/sale/edit";
import PurchaseEditService from "@repo/services/purchase/edit";
import SaleReturnService from "@repo/services/sale-return";
import PurchaseReturnService from "@repo/services/purchase-return";
import ReceiptService from "@repo/services/receipt";
import ReceiptEditService from "@repo/services/receipt/edit";
import SalaryService from "@repo/services/salary";
import SalaryEditService from "@repo/services/salary/edit";
import TransactionService from "@repo/services/transaction";
import CategoryService from "@repo/services/category";
import GodownService from "@repo/services/godown";
import ProductService from "@repo/services/product";
import PurchaseOrderService from "@repo/services/purchase-order";
import SaleOrderService from "@repo/services/sale-order";
import StockService from "@repo/services/stock";
import StockCountService from "@repo/services/stock-count";
import SettingService from "@repo/services/setting";

import { type LiveChange, liveBus } from "../live";

export const authService = new AuthService(new QueuedOtpSender());

export const categoryService = new CategoryService();

export const productService = new ProductService();

export const purchaseOrderService = new PurchaseOrderService();

export const saleOrderService = new SaleOrderService();

export const godownService = new GodownService();

export const stockService = new StockService();

export const jobsService = new JobsService();

export const accountsService = new AccountsService();

export const bankService = new BankService(accountsService);

export const partyService = new PartyService(accountsService);

export const landlordService = new LandlordService();
export const lenderService = new LenderService();

export const transactionService = new TransactionService();
export const stockCountService = new StockCountService(accountsService, transactionService);

export const receiptService = new ReceiptService(accountsService, transactionService, partyService);
export const receiptEditService = new ReceiptEditService(accountsService, transactionService, partyService);
export const saleService = new SaleService(accountsService, transactionService, partyService);
export const saleEditService = new SaleEditService(accountsService, transactionService, partyService);
export const purchaseEditService = new PurchaseEditService(accountsService, transactionService, partyService);
export const saleReturnService = new SaleReturnService(accountsService, transactionService, partyService);
export const purchaseService = new PurchaseService(accountsService, transactionService, partyService);
// a purchase bill read by Gemini for Auto fill
export const billReaderService = new BillReaderService();
export const purchaseReturnService = new PurchaseReturnService(accountsService, transactionService, partyService);

export const paymentService = new PaymentService(accountsService, transactionService, partyService);
export const paymentEditService = new PaymentEditService(accountsService, transactionService, partyService);

export const contraService = new ContraService(accountsService, transactionService);
export const contraEditService = new ContraEditService(accountsService, transactionService, contraService);

export const drawingService = new DrawingService(accountsService, transactionService);
export const drawingEditService = new DrawingEditService(accountsService, transactionService, drawingService);

export const otherService = new OtherService(accountsService, transactionService);
export const otherEditService = new OtherEditService(accountsService, otherService);

export const salaryService = new SalaryService(accountsService, transactionService);
export const salaryEditService = new SalaryEditService(accountsService, salaryService);

export const documentService = new DocumentService(paymentService);

export const dueService = new DueService(accountsService, transactionService, partyService);

export const settingService = new SettingService();

// who is dispatching changed: every tab, the one that did it too, reads the list again
export const dispatchingService = new DispatchingService(() =>
  liveBus.emit("change", { scope: "live", path: "live.dispatching", tabId: null } satisfies LiveChange),
);
