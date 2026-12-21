package org.dromara.erp.stocktake;

import org.dromara.common.core.exception.ServiceException;
import org.dromara.erp.stocktake.domain.StocktakeTypes.*;
import org.dromara.erp.stocktake.service.IStocktakeService;
import org.dromara.erp.stocktake.service.impl.StocktakeServiceImpl;
import org.dromara.erp.support.DocumentRequests;
import org.dromara.system.support.*;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import javax.sql.DataSource;
import java.util.*;
import java.time.LocalDate;
import org.dromara.erp.stocktake.service.impl.StockLedger;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import static org.junit.jupiter.api.Assertions.*;

class StocktakeTest extends FeatureDatabaseTest {
    private IStocktakeService service;
    private final Actor owner = new Actor(21,"owner",Set.of("list","query","history","add","edit","submit","approve"));
    private final LocalDate date = LocalDate.now(java.time.ZoneId.of("Asia/Shanghai"));

    @Override
    protected void configureFeature(DataSource ds) throws Exception {
        installDocument("stocktake");
        context.registerBean(JdbcTemplate.class, () -> new JdbcTemplate(ds));
        context.register(DocumentRequests.class, StockLedger.class, StocktakeServiceImpl.class);
    }

    @BeforeEach
    void prepare() {
        service = context.getBean(IStocktakeService.class);
        jdbc.execute("INSERT INTO sys_user(user_id,user_name,nick_name,status) VALUES(21,'owner','申请','0'),(22,'manager','审批','0'),(23,'keeper','保管','0')");
        jdbc.execute("INSERT INTO erp_stock(sku_code,sku_name,quantity) VALUES('A','纸',20),('B','墨',10)");
    }

    private String key() { return UUID.randomUUID().toString(); }
    private StocktakeResult call(Actor actor, Long id, String action, Command body) {
        return service.execute(actor,key(),id,action,body);
    }
    private StocktakeSave draft(StockInput... items) {
        return new StocktakeSave(null,"月末盘点",date,List.of(items));
    }


    @Test
    void replayAndOwnership() {
        var token = key();
        var a = new StockInput(null,"A",0);
        var doc = service.execute(owner,token,null,"add",draft(a));
        assertEquals(doc,service.execute(owner,token,null,"add",draft(a)));
        assertThrows(ServiceException.class, () -> service.execute(owner,token,null,"add",draft(new StockInput(null,"A",1))));
        var line = service.detail(owner,doc.id()).items().getFirst();
        assertEquals(20,line.bookQty());
        assertThrows(IllegalArgumentException.class, () -> a.unknown("bookQty",2));
        assertThrows(ServiceException.class, () -> service.detail(new Actor(22,"other",owner.permissions()),doc.id()));
        for (var bad : List.of(draft(a,a),draft(a,new StockInput(null,"Z",1)),draft(new StockInput(null,"A",-1)),
            draft(new StockInput(line.id(),"A",2)),new StocktakeSave(null,"未来",date.plusDays(1),List.of(a))))
            assertThrows(ServiceException.class, () -> call(owner,null,"add",bad));
        for (String table : List.of("erp_stocktake","erp_stocktake_line","erp_document_history","erp_idempotency"))
            assertEquals(1,jdbc.queryForObject("SELECT COUNT(*) FROM "+table,Integer.class));
    }

    @Test
    void staleSecondRowRollsBackFirstEvenWhenQuantityReturnsToOriginal() {
        var ledger = context.getBean(StockLedger.class);
        var tx = new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
        var doc = call(owner,null,"add",draft(new StockInput(null,"B",15),new StockInput(null,"A",0)));
        jdbc.update("UPDATE erp_stock SET revision=revision+2 WHERE sku_code='B'");
        assertThrows(ServiceException.class, () -> tx.executeWithoutResult(t -> ledger.post(doc.id())));
        assertEquals(20,jdbc.queryForObject("SELECT quantity FROM erp_stock WHERE sku_code='A'",Integer.class));
        assertThrows(ServiceException.class, () -> tx.executeWithoutResult(t -> ledger.checkCurrent(doc.id())));
        var updated = new StocktakeSave(1,"复盘",date,List.of(new StockInput(null,"A",0),new StockInput(null,"B",15)));
        // Without a workflow engine, even a draft cannot be edited via the service.
        assertThrows(ServiceException.class, () -> call(owner,doc.id(),"edit",updated));
        tx.executeWithoutResult(t -> ledger.replace(doc.id(),updated,ledger.lines(doc.id())));
        tx.executeWithoutResult(t -> ledger.post(doc.id()));
        assertEquals(List.of(0,15),jdbc.queryForList("SELECT quantity FROM erp_stock ORDER BY sku_code",Integer.class));
        assertThrows(ServiceException.class, () -> tx.executeWithoutResult(t -> ledger.post(doc.id())));
    }
}
