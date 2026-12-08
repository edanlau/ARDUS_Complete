module mipi_lvds_rx_ip (
    input  wire [1:0]  rx_in,
    input  wire        rx_inclock,
    output reg  [15:0] rx_out,
    output wire        rx_outclock
);
    reg [1:0] d_pos = 2'b00;
    reg [1:0] d_neg = 2'b00;
    reg [7:0] shift_lane0 = 8'h00;
    reg [7:0] shift_lane1 = 8'h00;
    reg [1:0] div_cnt = 2'b00;

    // DDR capture on both edges of the MIPI clock
    always @(posedge rx_inclock) begin
        d_pos <= rx_in;
    end

    always @(negedge rx_inclock) begin
        d_neg <= rx_in;
    end

    // 1:8 deserialization (2 bits/lane per clock cycle -> 8 bits every 4 cycles)
    always @(posedge rx_inclock) begin
        shift_lane0 <= {shift_lane0[5:0], d_pos[0], d_neg[0]};
        shift_lane1 <= {shift_lane1[5:0], d_pos[1], d_neg[1]};
        div_cnt     <= div_cnt + 2'd1;

        if (div_cnt == 2'b11) begin
            rx_out <= {shift_lane1[5:0], d_pos[1], d_neg[1],
                       shift_lane0[5:0], d_pos[0], d_neg[0]};
        end
    end

    // Recovered byte clock (rx_inclock / 4 = data_rate / 8)
    assign rx_outclock = div_cnt[1];
endmodule